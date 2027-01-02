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
| `specialists/own-things.onnx` | the model that names what the detector has found and tells the owner's thing from another one of its kind (only with a detector that has a head for it, or with personal items) |
| `specialists/strangers/` | pictures of other people's things of those kinds, and `strangers.json` with their authors |
| `config.json` | the user's device settings, copied from devices |

The device checks the signature with a public key it trusts, then every file's hash, before it
switches to the new package. `format` in the manifest is 1, or 2 when the detector describes itself (`sensepath.detector` in the metadata of
`detector.onnx`, see `ready_boxes.py` of the runtime): a device with an older program refuses it and goes on with the package it has. The same request always gives byte-for-byte the same zip, so a retry is harmless:
`createdAt` in the manifest is the time of the request. The device uses it to refuse an older package.

## The model for own things

`manifest.json` lists under `specialists` the small models that look closer at what the detector has found: the task, the
file, the size of the picture and the limits. A device passes over a task it does not know. There are two, done by one file:

* `own-things`: is this *my* key ring or just a key ring?
* `name`: is this a key ring at all? Only when the metadata of `detector.onnx` has a head made for this very file (the packager looks for
  its SHA-256 there). Training writes it; numbers are in the [README of ml-worker](../ml-worker/README.md).

`models/own-things.onnx` is [DINOv2](https://github.com/facebookresearch/dinov2) ViT-S/14 by Meta AI (code and weights:
Apache-2.0), unchanged but for the output (patches as unit vectors) and int8 weights: 22 MB, about 70 ms a picture on two
busy cores of a cloud computer. `tools/export_own_things.py` makes it. It was not trained on anybody's photos here.
Processors without VNNI instructions round int8 a little differently: on one picture (an emulated Haswell) the patches had a cosine of 0.989 to those of the
cloud computer, and both were equally close to the full model (0.991 and 0.992).

Measured with the runtime's `PatchMatcher`, up to 6 reference photos for a thing, compared only within one kind:

| | own thing recognised | another one taken for it |
| --- | --- | --- |
| 24 things of blind people (ORBIT-India), cut out by our detector: colours, 0.75 | 80 % | 72 % |
| the same, model alone, 0.68 / 0.76 | 77 % / 58 % | 15 % / 7 % |
| the same, model and strangers, 0.40 («схоже, мої») | 77 % | 8 % |
| the same, model and strangers, 0.46 («мої») | 66 % | 2 % |
| 86 things (CO3D) on foreign backgrounds, other light and size: colours, 0.75 | 97 % | 80 % |
| the same, model alone, 0.68 / 0.76 | 76 % / 41 % | 10 % / 1 % |
| the same, model and strangers, 0.40 | 86 % | 11 % |
| the same, model and strangers, 0.46 | 58 % | 2 % |

**Strangers** are 12 pictures of other people's things for each kind of the starter dataset (`models/strangers`, made by
`tools/build_strangers.py`). The mean likeness of the found thing to the three most alike of them, halved, is taken off its
likeness to the own thing: a dark or plain picture is like everything, and the limits then mean the same for more kinds.
A package takes only the kinds of its own things. For a kind without pictures the limits of the model alone hold.
Every found thing is compared with 12 pictures more, about 70 ms on the cloud computer, and the device reads them at start, about
a second for a kind there.

The limits were chosen on these same pictures, so expect a bit less at home; on either half of the things the numbers are
close. ORBIT is small: 115 foreign pictures. Weakest are glasses (33 % of the foreign ones pass 0.40) and backpacks (25 %):
many of them really look the same. The photos of CO3D (CC BY-NC) were only used to measure and are not in the
repository. Another file needs its own limits; they stand next to it in `specialists.py`.

**Cutting the thing out of its background** was tried and left out (step 3 of the order agreed for own things). On CO3D, at 5 % of the foreign pictures passing, own
ones are recognised in 74.7 % now, where patches that look like the middle weigh more, and in 76.7 % with the true outline instead (95 % interval of the gain: -1.3 to
+3.4 points, whole things drawn anew). Without any weights it is 52.4 %. So a model that cuts things out could win about two points at best, and would cost time and memory on the device.
A sharper cut made from the same patches gains 2.7 points there and nothing on ORBIT-India (69.9 against 69.2 %).

## Signing key

The private key comes from `Signing__PrivateKey` (PEM). Locally Helm makes one Ed25519 key per cluster
(Secret `packager-signing`, kept on upgrades), in the cloud too; `uv run packager-keygen` prints a new one. On start the packager uploads its public key to `device-packages/keys/<key id>.pem`.

A device takes the public keys once, when it is paired, and trusts no others. So keep the private key safe (it is not
in the backups). After a change every device has to be paired again: until then it refuses new packages and keeps the
one it has.

## Failures

* Model file missing or config not a JSON object: `PackageFailed` with the reason (the request itself is wrong).
* A photo of a personal item missing: the package is built without it, and the log says which one.
* Storage or Kafka down: the request is not committed and is tried again after 5 seconds.
* Anything else that breaks the build: `PackageFailed` too, so one odd request does not hold up the others.

The zip is put together on disk in small pieces, so its size does not depend on the memory limit; the files
in one package may take up to 1 GB.

## Layout

| File | What |
| --- | --- |
| `package.py` | builds and verifies the zip |
| `signing.py` | Ed25519 key loading, signing, verifying |
| `specialists.py`, `models/` | the small models that come with the packager, and their limits |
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
