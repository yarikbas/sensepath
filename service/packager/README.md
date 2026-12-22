# packager

Python service that turns a package request into a signed zip the wearable can run offline.

```
devices ──PackageRequested──▶ devices.package-requested ──▶ packager ──▶ packager.package-events ──▶ devices
                                                              │  ▲          (PackageBuilt / PackageFailed)
                              training-artifacts bucket ──────┘  └──── device-packages bucket
                              (model.onnx, model.blob)                 (packages/<id>.zip, keys/<key id>.pem)
```

## The package

| File | What |
| --- | --- |
| `manifest.json` | package id, owner, model id and version, labels, config version, signing key id, and a SHA-256 and size for every other file |
| `manifest.sig` | base64 Ed25519 signature of the exact bytes of `manifest.json` |
| `model/detector.onnx` | the detector (runs on any computer) |
| `model/detector.blob` | the same detector compiled for the OAK camera (only when training made one) |
| `labels.json` | class keys in the detector's output order |
| `names.json` | what the device calls the classes: `{"my-cup": "Моя чашка"}`, copied from catalog |
| `personal.json`, `personal/<id>/<n>.jpg` or `.png` | the owner's personal items and their reference photos |
| `config.json` | the user's device settings, copied from devices |

The device checks the signature with a public key it trusts, then every file's hash, before it
switches to the new package. The same request always gives byte-for-byte the same zip, so a retry is harmless:
`createdAt` in the manifest is the time of the request. The device uses it to refuse an older package.

## Signing key

The private key comes from `Signing__PrivateKey` (PEM). Locally Helm makes one Ed25519 key per cluster
(Secret `packager-signing`, kept on upgrades), in the cloud too; `uv run packager-keygen` prints a new one. On start the packager uploads its public key to `device-packages/keys/<key id>.pem`.

A device takes the public keys once, when it is paired, and trusts no others. So keep the private key safe (it is not
in the backups). After a change every device has to be paired again: until then it refuses new packages and keeps the
one it has.

## Failures

* Model file missing or config not a JSON object: `PackageFailed` with the reason (the request itself is wrong).
* Storage or Kafka down: the request is not committed and is tried again after 5 seconds.
* Anything else that breaks the build: `PackageFailed` too, so one odd request does not hold up the others.

The zip is put together on disk in small pieces, so its size does not depend on the memory limit; the files
in one package may take up to 1 GB.

## Layout

| File | What |
| --- | --- |
| `package.py` | builds and verifies the zip |
| `signing.py` | Ed25519 key loading, signing, verifying |
| `builder.py` | one request: build, upload, Built or Failed |
| `events.py` | protobuf envelopes in and out (same `EventEnvelope` as the other services) |
| `kafka.py` | the consume → build → produce → commit loop |
| `s3.py`, `config.py`, `health.py`, `main.py` | adapters and start-up |

## Run the tests

```bash
uv sync
uv run ruff check . && uv run ruff format --check .
uv run pytest                     # integration tests need Docker
uv run pytest -m "not integration"
```

## Settings

| Variable | Default |
| --- | --- |
| `Kafka__BootstrapServers` | required |
| `Kafka__GroupId` | `packager` |
| `Storage__ServiceUrl`, `Storage__AccessKey`, `Storage__SecretKey` | required |
| `Storage__Region` | `us-east-1` |
| `Packaging__Bucket` | `device-packages` |
| `Signing__PrivateKey` | required (Ed25519, PEM) |
| `PORT` | `8080` (health probes) |
