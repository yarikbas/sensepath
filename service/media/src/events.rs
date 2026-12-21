//! Kafka message format, the same as the C# outbox writes: the value is an `EventEnvelope`
//! (protobuf) and the headers repeat its id, type and trace context.

use std::time::SystemTime;

use prost::{Message, Name};
use prost_types::Any;
use sensepath_contracts::catalog::v1::ImageUploaded;
use sensepath_contracts::common::v1::EventEnvelope;
use sensepath_contracts::media::v1::{ImageProcessed, ImageRejected};
use uuid::Uuid;

pub const INPUT_TOPIC: &str = "catalog.image-events";
pub const OUTPUT_TOPIC: &str = "media.image-events";

/// Fixed namespace for result ids (UUID v5): one upload event always maps to the same result
/// id, so the consumer's inbox drops a result we had to publish twice.
const RESULT_NAMESPACE: Uuid = Uuid::from_u128(0x4f1c_8a52_7e0b_4d1a_9c37_2b6e_51d0_a8f3);

pub enum Incoming {
    Upload {
        event_id: String,
        traceparent: String,
        event: ImageUploaded,
    },
    /// Another event on the same topic; not ours to handle.
    Other,
    /// Not an envelope or a damaged payload. Retrying will not help.
    Broken(String),
}

pub fn read_upload(value: &[u8]) -> Incoming {
    let envelope = match EventEnvelope::decode(value) {
        Ok(e) => e,
        Err(e) => return Incoming::Broken(e.to_string()),
    };
    if envelope.event_type != ImageUploaded::full_name() {
        return Incoming::Other;
    }
    match envelope.payload.as_ref().map(Any::to_msg::<ImageUploaded>) {
        Some(Ok(event)) => Incoming::Upload {
            event_id: envelope.event_id,
            traceparent: envelope.traceparent,
            event,
        },
        Some(Err(e)) => Incoming::Broken(e.to_string()),
        None => Incoming::Broken("envelope without payload".into()),
    }
}

pub struct Outgoing {
    pub key: String,
    pub value: Vec<u8>,
    pub headers: Vec<(&'static str, String)>,
}

impl Outgoing {
    pub fn processed(source_event_id: &str, event: &ImageProcessed, traceparent: &str) -> Self {
        Self::wrap(source_event_id, &event.dataset_id, event, traceparent)
    }

    pub fn rejected(source_event_id: &str, event: &ImageRejected, traceparent: &str) -> Self {
        Self::wrap(source_event_id, &event.dataset_id, event, traceparent)
    }

    fn wrap<M: Message + Name>(
        source_event_id: &str,
        dataset_id: &str,
        event: &M,
        traceparent: &str,
    ) -> Self {
        let event_type = M::full_name();
        let event_id = Uuid::new_v5(
            &RESULT_NAMESPACE,
            format!("{source_event_id}/{event_type}").as_bytes(),
        )
        .to_string();
        let envelope = EventEnvelope {
            event_id: event_id.clone(),
            event_type: event_type.clone(),
            aggregate_id: dataset_id.into(),
            occurred_at: Some(SystemTime::now().into()),
            traceparent: traceparent.into(),
            payload: Some(Any::from_msg(event).expect("protobuf encoding into a Vec cannot fail")),
        };
        let mut headers = vec![
            ("event-id", event_id),
            ("event-type", event_type),
            ("content-type", "application/x-protobuf".to_string()),
        ];
        if !traceparent.is_empty() {
            headers.push(("traceparent", traceparent.into()));
        }
        Self {
            key: dataset_id.into(),
            value: envelope.encode_to_vec(),
            headers,
        }
    }
}
