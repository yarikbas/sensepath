//! Kafka message format shared with the C# services: an `EventEnvelope` around the payload,
//! plus `event-id`, `event-type`, `content-type` and `traceparent` headers.

use prost::{Message, Name};
use prost_types::Any;
use sensepath_contracts::catalog::v1::ImageUploaded;
use sensepath_contracts::common::v1::EventEnvelope;
use sensepath_contracts::media::v1::{ImageProcessed, ImageRejected};
use sensepath_media::events::{Incoming, Outgoing, read_upload};

fn envelope_of(event: &ImageUploaded) -> Vec<u8> {
    EventEnvelope {
        event_id: "e-1".into(),
        event_type: ImageUploaded::full_name(),
        aggregate_id: event.dataset_id.clone(),
        occurred_at: None,
        traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01".into(),
        payload: Some(Any::from_msg(event).unwrap()),
    }
    .encode_to_vec()
}

fn upload() -> ImageUploaded {
    ImageUploaded {
        image_id: "i1".into(),
        dataset_id: "d1".into(),
        object_key: "datasets/d1/i1".into(),
        ..Default::default()
    }
}

#[test]
fn reads_an_upload_event_from_its_envelope() {
    let Incoming::Upload {
        event_id,
        traceparent,
        event,
    } = read_upload(&envelope_of(&upload()))
    else {
        panic!("expected an upload");
    };
    assert_eq!(event_id, "e-1");
    assert_eq!(
        traceparent,
        "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01"
    );
    assert_eq!(event, upload());
}

#[test]
fn other_event_types_on_the_topic_are_skipped() {
    let other = EventEnvelope {
        event_id: "e-2".into(),
        event_type: "sensepath.catalog.v1.Something".into(),
        ..Default::default()
    };
    assert!(matches!(
        read_upload(&other.encode_to_vec()),
        Incoming::Other
    ));
}

#[test]
fn garbage_is_reported_and_not_retried_forever() {
    assert!(matches!(
        read_upload(b"\xff\xff not protobuf"),
        Incoming::Broken(_)
    ));
}

#[test]
fn wraps_a_result_in_an_envelope_keyed_by_dataset() {
    let processed = ImageProcessed {
        image_id: "i1".into(),
        dataset_id: "d1".into(),
        ..Default::default()
    };
    let out = Outgoing::processed("e-1", &processed, "00-abc-def-01");

    assert_eq!(out.key, "d1");
    let envelope = EventEnvelope::decode(out.value.as_slice()).unwrap();
    assert_eq!(envelope.event_type, "sensepath.media.v1.ImageProcessed");
    assert_eq!(envelope.aggregate_id, "d1");
    assert_eq!(envelope.traceparent, "00-abc-def-01");
    assert!(envelope.occurred_at.is_some());
    assert_eq!(
        envelope
            .payload
            .unwrap()
            .to_msg::<ImageProcessed>()
            .unwrap(),
        processed
    );

    let header = |name: &str| {
        out.headers
            .iter()
            .find(|(n, _)| *n == name)
            .map(|(_, v)| v.as_str())
    };
    assert_eq!(header("event-id"), Some(envelope.event_id.as_str()));
    assert_eq!(
        header("event-type"),
        Some("sensepath.media.v1.ImageProcessed")
    );
    assert_eq!(header("content-type"), Some("application/x-protobuf"));
    assert_eq!(header("traceparent"), Some("00-abc-def-01"));
}

#[test]
fn the_same_upload_always_gives_the_same_result_id_so_catalog_can_drop_repeats() {
    let processed = ImageProcessed {
        dataset_id: "d1".into(),
        ..Default::default()
    };
    let rejected = ImageRejected {
        dataset_id: "d1".into(),
        ..Default::default()
    };
    let id = |o: Outgoing| EventEnvelope::decode(o.value.as_slice()).unwrap().event_id;

    let a = id(Outgoing::processed("e-1", &processed, ""));
    assert_eq!(a, id(Outgoing::processed("e-1", &processed, "")));
    assert_ne!(a, id(Outgoing::processed("e-2", &processed, "")));
    assert_ne!(a, id(Outgoing::rejected("e-1", &rejected, "")));
    assert!(uuid::Uuid::parse_str(&a).is_ok());
}
