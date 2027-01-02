# media

Cleans every uploaded photo before anything else uses it. Rust, stateless (no database).

```
catalog ──ImageUploaded──► Kafka catalog.image-events ──► media
media:  read upload from storage
        → decode (JPEG/PNG/WebP), refuse broken, tiny (<32 px) or huge (>50 MP) pictures
        → turn upright using the EXIF orientation
        → find faces (YuNet, in the whole photo and in its parts, turned four ways) and pixelate them
        → write a clean copy without any metadata (EXIF, GPS, camera)   <key>.clean
        → write a 256 px JPEG preview                                   <key>.thumb
        → dHash: 64-bit perceptual hash for spotting duplicates
media ──ImageProcessed / ImageRejected──► Kafka media.image-events ──► catalog
media:  delete the upload (it still has GPS and faces), then commit the Kafka offset
```

## Reliability without a database

- The offset is committed only after the result is published and the upload deleted: a crash means the event is
  delivered again, never lost.
- Processing is deterministic and a retry reuses `<key>.clean` when the upload is already gone, so doing it twice gives
  the same result.
- The result's event id is a UUID v5 of the upload's event id, so catalog's inbox drops a repeated result.
- While storage or Kafka is down, a photo is retried in place (`Media__RetryDelaySeconds`, default 5), keeping the
  order within a dataset. An event that cannot be decoded at all is logged and skipped.
- If face detection or anything else in the cleaning fails, the photo is rejected (`Unreadable`), not kept and not tried
  again: an error means "could not look", never "no faces", and one odd photo must not hold up everyone else's.

## Layout

| File | Role |
|---|---|
| `src/photo.rs` | Pure image work: decode, limits, orientation, encode, thumbnail, dHash, pixelate |
| `src/faces.rs` | `FaceDetector` port and the YuNet adapter (`models/`, MIT licence) |
| `src/pipeline.rs` | One photo end to end; `BlobStore` port |
| `src/storage.rs` | S3 adapter (SeaweedFS locally) |
| `src/events.rs` | `EventEnvelope` format shared with the C# outbox |
| `src/worker.rs` | Kafka loop, retries, trace propagation (`traceparent`) |
| `src/health.rs`, `src/telemetry.rs`, `src/config.rs`, `src/main.rs` | Probes, JSON logs + OTLP traces, settings, start-up |

Settings use the same names as the C# services: `Kafka__BootstrapServers`, `Storage__ServiceUrl`, `Storage__Bucket`,
`Storage__AccessKey`, `Storage__SecretKey`, plus `Media__FaceModel` and `Media__RetryDelaySeconds`.

## Tests

`cargo test` (needs Docker for the integration tests):

- `tests/photo.rs`, `tests/faces.rs`: real pictures in `tests/fixtures` (a NASA public-domain portrait for faces);
- `tests/pipeline.rs`: the whole step with in-memory storage and a stand-in detector;
- `tests/s3_store.rs`: the S3 adapter against SeaweedFS;
- `tests/end_to_end.rs`: Kafka in, SeaweedFS, Kafka out, with the real face model.

The Helm chart is part of the umbrella release but switched off (`media.enabled: false`) until catalog reads the
results; otherwise catalog would still link the deleted uploads. It is on since catalog reads the results.
