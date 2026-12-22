//! The real service loop: Kafka in, SeaweedFS, Kafka out. Needs Docker.

mod common;

use std::sync::Arc;
use std::time::Duration;

use prost::{Message, Name};
use prost_types::Any;
use rdkafka::ClientConfig;
use rdkafka::consumer::{Consumer, StreamConsumer};
use rdkafka::message::{Header, Headers, Message as _, OwnedHeaders};
use rdkafka::producer::{FutureProducer, FutureRecord};
use sensepath_contracts::catalog::v1::ImageUploaded;
use sensepath_contracts::common::v1::EventEnvelope;
use sensepath_contracts::media::v1::{ImageProcessed, ImageRejected, RejectionReason};
use sensepath_media::events::{INPUT_TOPIC, OUTPUT_TOPIC};
use sensepath_media::faces::YuNet;
use sensepath_media::health::Health;
use sensepath_media::photo::Limits;
use sensepath_media::pipeline::Processor;
use sensepath_media::worker::{self, Worker};
use testcontainers::ImageExt;
use testcontainers::runners::AsyncRunner;
use testcontainers_modules::kafka::apache::{KAFKA_PORT, Kafka};

const TRACEPARENT: &str = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";

fn fixture(name: &str) -> Vec<u8> {
    std::fs::read(format!(
        "{}/tests/fixtures/{name}",
        env!("CARGO_MANIFEST_DIR")
    ))
    .unwrap()
}

async fn publish(brokers: &str, event_id: &str, event: &ImageUploaded) {
    let producer: FutureProducer = ClientConfig::new()
        .set("bootstrap.servers", brokers)
        .create()
        .unwrap();
    let envelope = EventEnvelope {
        event_id: event_id.into(),
        event_type: ImageUploaded::full_name(),
        aggregate_id: event.dataset_id.clone(),
        occurred_at: None,
        traceparent: TRACEPARENT.into(),
        payload: Some(Any::from_msg(event).unwrap()),
    }
    .encode_to_vec();
    let headers = OwnedHeaders::new().insert(Header {
        key: "event-id",
        value: Some(event_id),
    });
    producer
        .send(
            FutureRecord::to(INPUT_TOPIC)
                .key(&event.dataset_id)
                .payload(&envelope)
                .headers(headers),
            Duration::from_secs(10),
        )
        .await
        .unwrap();
}

fn upload(image: &str, key: &str) -> ImageUploaded {
    ImageUploaded {
        image_id: image.into(),
        dataset_id: "d1".into(),
        owner_id: "u1".into(),
        object_key: key.into(),
        content_type: "image/jpeg".into(),
        size_bytes: 1,
        uploaded_at: None,
    }
}

#[tokio::test]
async fn cleans_uploaded_photos_and_announces_the_results() {
    let kafka = Kafka::default()
        // The default GraalVM image crashes (segfault) or hangs at start on some CI machines.
        .with_jvm_image()
        .with_tag("4.0.0")
        .start()
        .await
        .expect("Docker must be running");
    let brokers = format!(
        "127.0.0.1:{}",
        kafka.get_host_port_ipv4(KAFKA_PORT).await.unwrap()
    );
    let storage = common::seaweedfs().await;

    storage
        .put("datasets/d1/face", fixture("astronaut.jpg"))
        .await;
    storage
        .put("datasets/d1/junk", fixture("not-an-image.jpg"))
        .await;
    publish(&brokers, "e-face", &upload("face", "datasets/d1/face")).await;
    publish(&brokers, "e-junk", &upload("junk", "datasets/d1/junk")).await;

    let model = YuNet::load(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/models/face_detection_yunet_2023mar.onnx"
    ))
    .unwrap();
    let processor = Processor::new(storage.store().await, Arc::new(model), Limits::default());
    let health = Health::default();
    let worker = Worker::new(
        processor,
        worker::consumer(&brokers, "media-test").unwrap(),
        worker::producer(&brokers).unwrap(),
        Duration::from_millis(200),
        health.clone(),
    );
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    let running = tokio::spawn(worker.run(async {
        stopped.await.ok();
    }));

    // Read what media announced.
    let reader: StreamConsumer = ClientConfig::new()
        .set("bootstrap.servers", &brokers)
        .set("group.id", "test-reader")
        .set("auto.offset.reset", "earliest")
        .create()
        .unwrap();
    reader.subscribe(&[OUTPUT_TOPIC]).unwrap();
    let mut results = Vec::new();
    while results.len() < 2 {
        let message = match tokio::time::timeout(Duration::from_secs(60), reader.recv())
            .await
            .expect("no result in time")
        {
            Ok(m) => m,
            // The output topic appears with media's first result.
            Err(_) => continue,
        };
        let header = |name: &str| {
            message.headers().and_then(|h| {
                h.iter()
                    .find(|x| x.key == name)
                    .and_then(|x| x.value)
                    .map(|v| String::from_utf8(v.to_vec()).unwrap())
            })
        };
        assert_eq!(message.key(), Some(b"d1".as_slice()));
        assert_eq!(
            header("traceparent").unwrap()[3..35],
            TRACEPARENT[3..35],
            "same trace"
        );
        results.push(EventEnvelope::decode(message.payload().unwrap()).unwrap());
    }
    assert!(health.is_ready());
    stop.send(()).unwrap();
    running.await.unwrap();

    let processed = results
        .iter()
        .find(|e| e.event_type == ImageProcessed::full_name())
        .unwrap();
    let processed = processed
        .payload
        .as_ref()
        .unwrap()
        .to_msg::<ImageProcessed>()
        .unwrap();
    assert_eq!(processed.image_id, "face");
    assert_eq!(processed.faces_blurred, 1);
    let rejected = results
        .iter()
        .find(|e| e.event_type == ImageRejected::full_name())
        .unwrap();
    let rejected = rejected
        .payload
        .as_ref()
        .unwrap()
        .to_msg::<ImageRejected>()
        .unwrap();
    assert_eq!(rejected.reason(), RejectionReason::Unreadable);

    // Only the clean copy and its preview are left; the upload with metadata and the junk are gone.
    assert_eq!(
        storage.keys().await,
        ["datasets/d1/face.clean", "datasets/d1/face.thumb"]
    );
}
