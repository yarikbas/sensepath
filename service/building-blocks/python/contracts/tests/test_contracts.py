"""The generated classes must round-trip the events that C# services publish."""

from datetime import UTC, datetime

from google.protobuf.any_pb2 import Any

from sensepath.common.v1.envelope_pb2 import EventEnvelope
from sensepath.identity.v1.events_pb2 import UserRegistered


def test_user_registered_round_trips_inside_an_envelope() -> None:
    event = UserRegistered(
        user_id="0199a1b2-0000-7000-8000-000000000001",
        email="olena@example.com",
        display_name="Олена",
        preferred_language="uk",
    )
    event.registered_at.FromDatetime(datetime(2026, 11, 30, 12, 0, tzinfo=UTC))
    payload = Any()
    payload.Pack(event)
    envelope = EventEnvelope(
        event_id="0199a1b2-0000-7000-8000-0000000000aa",
        event_type=UserRegistered.DESCRIPTOR.full_name,
        aggregate_id=event.user_id,
        payload=payload,
    )

    decoded = EventEnvelope.FromString(envelope.SerializeToString())
    received = UserRegistered()

    assert decoded.event_type == "sensepath.identity.v1.UserRegistered"
    assert decoded.payload.Unpack(received)
    assert received == event
    assert received.display_name == "Олена"


def test_type_url_matches_what_csharp_writes() -> None:
    payload = Any()
    payload.Pack(UserRegistered(user_id="u1"))

    assert payload.type_url == "type.googleapis.com/sensepath.identity.v1.UserRegistered"
