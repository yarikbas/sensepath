# catalog

Object classes ("keys", "500 UAH") and datasets (a user's collection of photos for chosen classes, the input for training).

| Endpoint (behind the gateway at `/api/catalog`) | What |
|---|---|
| `GET /classes` | Library classes plus the caller's own, ordered by name |
| `POST /classes` `{key, name, library?}` | Personal class; `library: true` needs the `admin` role |
| `DELETE /classes/{id}` | Only if no dataset uses it (`409 ClassInUse`) |
| `GET /datasets?search=&status=&sort=&page=&pageSize=` | Caller's datasets; `returned` marks one an admin sent back. `sort`: `name`, `-name`, `updatedAt`, `-updatedAt` (default), `createdAt`, `-createdAt` |
| `GET/PUT/DELETE /datasets/{id}`, `POST /datasets` `{name, description?, classIds}` | Only a `Draft` can be changed (`409 DatasetLocked`) |
| `POST /datasets/{id}/images` `{contentType, fileName?}` | Starts a photo upload: returns a signed `uploadUrl` (15 min) |
| `POST /datasets/{id}/images/{imageId}/complete` | Checks the file in storage, marks it uploaded, publishes `ImageUploaded` (`409 UploadMissing` if not uploaded) |
| `GET /datasets/{id}/images`, `DELETE /datasets/{id}/images/{imageId}` | Photos with signed `downloadUrl` and `thumbnailUrl` (10 min), size, blurred faces, `duplicateOf`, `rejection`; delete removes every copy |

### Photo upload

```
browser ──POST images──► catalog: record (AwaitingUpload) + signed PUT link
browser ──PUT file─────► http://localhost:8080/catalog-images/... ──nginx──► SeaweedFS (S3)
browser ──POST complete► catalog: HEAD object → size/type check → Uploaded + ImageUploaded (outbox) ──► Kafka ──► media
```

- Files never pass through the services; the signed link allows exactly one key and one content type, for 15 minutes.
- JPEG, PNG and WebP up to 15 MB. A file that is too large is deleted on `complete`.
- Storage sits behind `IBlobStorage`; the S3 adapter (`Storage:*` settings) works with SeaweedFS, AWS S3 and other S3-compatible stores.

### Labeling and review

```
owner ──POST /datasets/{id}/labeling──► catalog ──ILabelingTool──► Label Studio project (classes + cleaned photos)
people draw boxes in Label Studio (http://localhost:8090)
owner ──POST …/labeling/submit──► catalog copies the boxes (fractions 0..1) → InReview
admin ──GET /review, GET /datasets/{id}/annotations, POST …/review/approve | reject {note}
approve → Ready + DatasetReady (outbox → catalog.dataset-events) for training
```

| Endpoint | What |
|---|---|
| `POST /datasets/{id}/labeling` | Owner: Draft → Labeling. Needs classes and cleaned photos, none still processing (`NoClasses`, `NoPhotos`, `PhotosProcessing`). Returns `{url, done, total}` |
| `GET /datasets/{id}/labeling` | Owner or admin: link and progress |
| `POST /datasets/{id}/labeling/submit` | Owner: copies labels, Labeling → InReview; `409 LabelingIncomplete` with `done`/`total` while photos are left |
| `GET /review` | Admin: datasets waiting for review |
| `GET /datasets/{id}/annotations` | Owner or admin: cleaned photos with their boxes |
| `POST /datasets/{id}/review/approve`, `…/reject {note}` | Admin: Ready, or back to Labeling with the note (`reviewNote` on the dataset) |

If Label Studio fails, the answer is `502 LabelingUnavailable` and nothing changes (a half-made project is deleted).
Deleting a dataset deletes its project too.

## Files of deleted things

Deleting a photo or a dataset writes its files, the manifest and the labeling project to the `leftovers` table in the
same transaction. A background job deletes them within a minute and tries again every 10 minutes while storage or
Label Studio is down. An upload link works for 15 minutes, also after the photo was cleaned or deleted, so the
original is deleted once more an hour after the photo was started.

Every deleted dataset emits `DatasetDeleted` (`catalog.dataset-events`), so other services delete what they made of it.
`UserDeleted` (`identity.user-events`) deletes the person's datasets the same way, their own classes and photo consent.

An upload that was not cleaned within a day goes: if nobody finished it, without a trace; if media never answered, the
photo is `Rejected` with `NotProcessed`.

### Cleaning results from media

```
media ──ImageProcessed / ImageRejected──► Kafka media.image-events ──► catalog inbox (idempotent)
```

- `ImageProcessed`: status `Processed`; the links now point at the clean copy (`<key>.clean`, no EXIF/GPS, faces
  blurred) and the 256 px preview (`<key>.thumb`). The perceptual hash is compared with the dataset's other photos;
  a distance of 5 bits or less marks the photo as a duplicate of the earliest look-alike (`duplicateOf`), shown to the
  person but not deleted.
- `ImageRejected`: status `Rejected` with a reason (`Unreadable`, `TooSmall`, `TooLarge`, or catalog's own `NotProcessed`); nothing is downloadable.
- A result for a photo that was deleted meanwhile removes the clean copy and the preview, so no file is orphaned.
- Results only move a photo out of `Uploaded`, so a replayed or late event changes nothing.

Errors are problem details with a stable `code` (e.g. `InvalidClassKey`, `ClassKeyTaken`, `ClassNotFound`) that the web app translates.

Rules worth knowing:
- A starter library is created by the `StarterLibrary` migration: all hryvnia banknotes (`uah-1` … `uah-1000`) and
  common household objects (`keys`, `wallet`, `glasses`, …). Their ids are UUIDv5 of the key, the same in every
  environment. Users bring their own photos; the library holds only the classes.
- A class key is a lowercase slug and becomes the model label, so it must be unique among the classes one user can pick (library + own).
- Another user's dataset or personal class answers `404`, never `403`, so ids cannot be probed.
- Names sort and search in Ukrainian order, ignoring case (PostgreSQL ICU collation `uk-x-icu`).
- The service checks access tokens itself with identity's JWKS (`SensePath.ServiceDefaults`), even behind the gateway.

```bash
dotnet test                       # unit + integration (PostgreSQL and SeaweedFS in Testcontainers)
dotnet run --project src/SensePath.Catalog.Api   # needs PostgreSQL and identity (Jwt:JwksUrl)
```

Layers: `Domain` (rules) ← `Application` (use cases, `ICatalogStore` port) ← `Infrastructure` (EF Core adapter) ← `Api` (HTTP).
