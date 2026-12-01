//! The generated types must round-trip the events that C# services publish.

use prost::Message;
use prost_types::{Any, Timestamp};
use sensepath_contracts::common::v1::EventEnvelope;
use sensepath_contracts::identity::v1::UserRegistered;

#[test]
fn user_registered_round_trips_inside_an_envelope() {
    let event = UserRegistered {
        user_id: "0199a1b2-0000-7000-8000-000000000001".into(),
        email: "olena@example.com".into(),
        display_name: "Олена".into(),
        preferred_language: "uk".into(),
        registered_at: Some(Timestamp {
            seconds: 1_796_040_000,
            nanos: 0,
        }),
    };
    let envelope = EventEnvelope {
        event_id: "0199a1b2-0000-7000-8000-0000000000aa".into(),
        event_type: "sensepath.identity.v1.UserRegistered".into(),
        aggregate_id: event.user_id.clone(),
        payload: Some(Any::from_msg(&event).unwrap()),
        ..Default::default()
    };

    let decoded = EventEnvelope::decode(envelope.encode_to_vec().as_slice()).unwrap();
    let received: UserRegistered = decoded.payload.unwrap().to_msg().unwrap();

    assert_eq!(received, event);
}

#[test]
fn type_url_matches_what_csharp_writes() {
    let any = Any::from_msg(&UserRegistered::default()).unwrap();

    assert_eq!(
        any.type_url,
        "type.googleapis.com/sensepath.identity.v1.UserRegistered"
    );
}
