//! Kafka adapter around the pipeline: read `catalog.image-events`, clean the photo, publish the
//! result to `media.image-events`, delete the upload, then commit the offset.
//!
//! The offset is committed only after all of that, so a crash means the event comes again
//! (at-least-once). The pipeline gives the same output for the same input and the result keeps
//! the same event id, so catalog's inbox drops the repeat. While storage or Kafka is down a photo is
//! retried in place, which keeps the order of events for one dataset; a photo that cannot be cleaned
//! is rejected at once.

use std::collections::HashMap;
use std::future::Future;
use std::time::Duration;

use opentelemetry::global;
use rdkafka::ClientConfig;
use rdkafka::consumer::{CommitMode, Consumer, StreamConsumer};
use rdkafka::error::KafkaResult;
use rdkafka::message::{BorrowedMessage, Header, Message, OwnedHeaders};
use rdkafka::producer::{FutureProducer, FutureRecord};
use sensepath_contracts::catalog::v1::ImageUploaded;
use tracing::{Instrument, error, info, info_span, warn};
use tracing_opentelemetry::OpenTelemetrySpanExt;

use crate::events::{INPUT_TOPIC, Incoming, OUTPUT_TOPIC, Outgoing, read_upload};
use crate::faces::FaceDetector;
use crate::health::Health;
use crate::pipeline::{BlobStore, Outcome, Processor};

pub fn consumer(brokers: &str, group: &str) -> KafkaResult<StreamConsumer> {
    ClientConfig::new()
        .set("bootstrap.servers", brokers)
        .set("group.id", group)
        .set("client.id", "media")
        .set("enable.auto.commit", "false")
        .set("auto.offset.reset", "earliest")
        // The topic may not exist yet on a fresh cluster: wait for it instead of failing.
        .set("allow.auto.create.topics", "true")
        .create()
}

pub fn producer(brokers: &str) -> KafkaResult<FutureProducer> {
    ClientConfig::new()
        .set("bootstrap.servers", brokers)
        .set("client.id", "media")
        .set("acks", "all")
        .set("enable.idempotence", "true")
        .create()
}

pub struct Worker<S, D> {
    processor: Processor<S, D>,
    consumer: StreamConsumer,
    producer: FutureProducer,
    retry_delay: Duration,
    health: Health,
}

#[derive(Debug, thiserror::Error)]
enum StepError {
    #[error(transparent)]
    Storage(#[from] crate::pipeline::StorageError),
    #[error("publishing the result failed: {0}")]
    Publish(String),
}

impl<S: BlobStore, D: FaceDetector> Worker<S, D> {
    pub fn new(
        processor: Processor<S, D>,
        consumer: StreamConsumer,
        producer: FutureProducer,
        retry_delay: Duration,
        health: Health,
    ) -> Self {
        Self {
            processor,
            consumer,
            producer,
            retry_delay,
            health,
        }
    }

    pub async fn run(self, shutdown: impl Future<Output = ()>) {
        tokio::pin!(shutdown);
        if let Err(e) = self.consumer.subscribe(&[INPUT_TOPIC]) {
            error!(error = %e, "cannot subscribe to {INPUT_TOPIC}");
            return;
        }
        self.health.set_ready(true);
        info!("listening on {INPUT_TOPIC}");

        loop {
            let message = tokio::select! {
                () = &mut shutdown => break,
                m = self.consumer.recv() => m,
            };
            let message = match message {
                Ok(m) => m,
                Err(e) => {
                    warn!(error = %e, "Kafka read failed");
                    tokio::time::sleep(Duration::from_secs(1)).await;
                    continue;
                }
            };

            match read_upload(message.payload().unwrap_or_default()) {
                Incoming::Other => {}
                Incoming::Broken(reason) => {
                    // Retrying cannot repair it; log loudly and move on so the partition is not stuck.
                    error!(offset = message.offset(), partition = message.partition(), %reason, "skipping an unreadable event");
                }
                Incoming::Upload {
                    event_id,
                    traceparent,
                    event,
                } => {
                    let span = info_span!("process image", image_id = %event.image_id, dataset_id = %event.dataset_id);
                    span.set_parent(parent_context(&traceparent)).ok();
                    loop {
                        let attempt = self
                            .handle(&event_id, &traceparent, &event)
                            .instrument(span.clone())
                            .await;
                        match attempt {
                            Ok(()) => break,
                            Err(e) => {
                                warn!(image_id = %event.image_id, error = %e, "photo failed, will retry");
                                tokio::select! {
                                    () = &mut shutdown => return,
                                    () = tokio::time::sleep(self.retry_delay) => {}
                                }
                            }
                        }
                    }
                }
            }
            self.commit(&message);
        }
        info!("stopped");
    }

    async fn handle(
        &self,
        event_id: &str,
        incoming_trace: &str,
        event: &ImageUploaded,
    ) -> Result<(), StepError> {
        let trace = current_traceparent().unwrap_or_else(|| incoming_trace.to_string());
        let outgoing = match self.processor.process(event).await? {
            Outcome::Gone => {
                info!(image_id = %event.image_id, "photo was deleted before processing");
                return Ok(());
            }
            Outcome::Processed(done) => {
                info!(image_id = %done.image_id, faces = done.faces_blurred, "photo cleaned");
                Outgoing::processed(event_id, &done, &trace)
            }
            Outcome::Rejected(rejected) => {
                info!(image_id = %rejected.image_id, reason = ?rejected.reason(), "photo rejected");
                Outgoing::rejected(event_id, &rejected, &trace)
            }
        };
        self.publish(&outgoing).await?;
        self.processor.finish(event).await?;
        Ok(())
    }

    async fn publish(&self, out: &Outgoing) -> Result<(), StepError> {
        let headers = out
            .headers
            .iter()
            .fold(OwnedHeaders::new(), |h, (name, value)| {
                h.insert(Header {
                    key: name,
                    value: Some(value.as_bytes()),
                })
            });
        let record = FutureRecord::to(OUTPUT_TOPIC)
            .key(&out.key)
            .payload(&out.value)
            .headers(headers);
        self.producer
            .send(record, Duration::from_secs(30))
            .await
            .map(|_| ())
            .map_err(|(e, _)| StepError::Publish(e.to_string()))
    }

    fn commit(&self, message: &BorrowedMessage<'_>) {
        if let Err(e) = self.consumer.commit_message(message, CommitMode::Async) {
            // Not fatal: the event is delivered again and handled idempotently.
            warn!(error = %e, "offset commit failed");
        }
    }
}

fn parent_context(traceparent: &str) -> opentelemetry::Context {
    let carrier = HashMap::from([("traceparent".to_string(), traceparent.to_string())]);
    global::get_text_map_propagator(|p| p.extract(&carrier))
}

/// W3C trace context of the current span, when tracing is switched on.
fn current_traceparent() -> Option<String> {
    let mut carrier = HashMap::new();
    let context = tracing::Span::current().context();
    global::get_text_map_propagator(|p| p.inject_context(&context, &mut carrier));
    carrier.remove("traceparent")
}
