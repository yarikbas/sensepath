# catalog

Object classes ("keys", "500 UAH") and datasets (a user's collection of photos for chosen classes, the input for training).

| Endpoint (behind the gateway at `/api/catalog`) | What |
|---|---|
| `GET /classes` | Library classes (each has ready photos) plus the caller's own, ordered by name |
| `POST /classes` `{key, name}` | Personal class |
| `GET /classes/wanted` | Annotators and admins: kinds of things people want recognised and the catalogue does not have (`name`, `people`, `since`), the most wanted first |
| `DELETE /classes/{id}` | Only if no dataset uses it (`409 ClassInUse`) |
| `GET /datasets?kind=&search=&status=&sort=&page=&pageSize=` | Caller's datasets. `kind`: `training` (a helper's), `personal` (photos of one own thing) or `wanted` (any thing of a kind; its photos are collected for the person, who adds none); `returned` marks one an annotator sent back; `classes` are the names, `photos` and `checked` count the own photos. `sort`: `name`, `-name`, `updatedAt`, `-updatedAt` (default), `createdAt`, `-createdAt` |
| `GET/PUT/DELETE /datasets/{id}`, `POST /datasets` `{name, description?, classIds, kind?}` | Only a `Draft` can be changed (`409 DatasetLocked`) |
| `GET /starter`, `GET /starter/photos?page=` | The catalogue: classes with photo counts and previews; the ready-made photos with their authors and licences, 60 on a page |
| `POST /datasets/{id}/images` `{contentType, fileName?, classId?}` | Starts a photo upload of one class (a dataset with one class needs no `classId`): returns a signed `uploadUrl` (15 min) |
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

### From a draft to a dataset a model can learn from

```
owner ──POST /datasets/{id}/send {publish}──► photos of the catalogue join their classes (files are shared, not copied)
   no photo of the owner's own ───► Ready
   own photos ────────────────────► Labeling: each photo waits for an annotator
annotator ──POST /labeling/next──► a random photo of somebody else, held for 15 minutes
   └── boxes around the things │ refuses the photo │ corrects the name of a class ──► next photo
last photo decided ──► Ready (with publish: the photos and classes join the catalogue)
                 └──► Draft when a class is left without a photo; the owner sees which one
Ready ──DatasetReady (outbox → catalog.dataset-events)──► training
```

One annotator's decision is final. The owner can take a dataset back (`reopen`), add things and send it again: photos
that were accepted stay accepted, only new ones are checked. An annotator never gets their own photos and never sees
whose a photo is. Decisions about one dataset come one after another (row lock), so of two last photos only one finishes it.

| Endpoint | What |
|---|---|
| `POST /datasets/{id}/send` `{publish?}` | Owner: Draft → Labeling or Ready. `publish`: the checked photos may be used by everybody through the catalogue. `NoClasses`, `PhotosProcessing`, `StarterNotReady` (409), `ClassWithoutPhotos` with `classes`: names of classes that have neither own photos nor ones in the catalogue |
| `POST /datasets/{id}/reopen` | Owner: back to Draft from Labeling or Ready |
| `GET /labeling` | Annotator: `{waiting, ownWaiting, accepted, refused}` |
| `POST /labeling/next?insteadOf=` | The photo the annotator already holds, or a random one that waits; `insteadOf` asks for another. `204`: nothing waits |
| `GET /labeling/history?page=` | Own decisions, newest first; `canChange` while the dataset is not finished |
| `GET /labeling/photos/{id}` | A photo the annotator decided about, to decide again |
| `PUT /labeling/photos/{id}` | `{boxes}` accepts the photo, `{refusal, note?}` refuses it: `NotThere`, `Unclear`, `TooSmall`, `Unsuitable`, `Other` (needs a note). `409 PhotoTaken`: somebody else was faster, or the owner took the dataset back |
| `PUT /labeling/photos/{id}/classes/{classId}` `{key, name}` | "Мобілка" → "Телефон" in the whole dataset. A class of that name in the catalogue or among the owner's is taken instead; `LibraryClass` for a class of the catalogue |
| `PUT /datasets/{id}/images/{imageId}/labels` | Owner, training draft only: `{boxes, credit}` of a photo labelled elsewhere, instead of those it had (`UnknownLabel`, `InvalidBox`, `TooManyBoxes`, `InvalidCredit`). The annotator starts with these boxes; photos with a credit earn no discount |
| `GET /datasets/{id}/annotations` | Owner or admin: usable photos with their boxes, and whom to credit for ready-made ones. The site makes the export from it (see below) |

The annotator earns the discount for the boxes they checked (`checked_annotation_count` of `DatasetReady`), not for
boxes that came with the catalogue.

### Ready-made dataset

```
release: starter/starter.json + starter/photos ──StarterImporter──► library classes, dataset, photos ──ImageUploaded──► media
media: every photo cleaned ──► boxes saved, dataset Ready ──DatasetReady (starter = true)──► training, devices
person ──dataset with a class of the catalogue, send──► its photos point at the same files ──DatasetReady──► training
```

- A library class exists only together with photos: it comes from `starter/starter.json`, or from a dataset whose owner
  published the checked photos. A class that leaves the release stays visible only to people whose datasets use it.
- The import runs after every start until nothing is left to do. A release with other photos, boxes or classes
  updates the dataset; the same release changes nothing. Without the folder (`Starter:Path`) it does nothing.
- The dataset belongs to an id no account has (`StarterLibrary.OwnerId`): everyone reads it, nobody changes it.
- A dataset with photos of the catalogue shares the files: deleting it leaves them alone. Neither the ready-made
  dataset nor its photos in other datasets earn contributor credit.
- More things come in packs (`CataloguePacks:Url`, [starter/README.md](starter/README.md)). After the ready-made dataset
  `CataloguePackImport` brings them one by one; a pack is shown when media has cleaned all its photos. Packs are not
  announced to training: nobody trains on a whole pack. While a pack is being prepared, only its own things answer
  `StarterNotReady`. Without the internet the import tries again every minute and the rest works as usual.
- Where the photos come from and how to add some: [starter/README.md](starter/README.md).

## Export and import

The browser puts the ZIP together itself (`service/web`, `dataset-export.ts`): files never pass through the
services. Inside are `images/default/`, the boxes in `annotations/instances_default.json` (COCO, the layout CVAT opens,
category name = class key), `sensepath.json` (`format`, `version`, kind, name, classes with their names, credits by file name) and, with
ready-made photos, `CREDITS.txt` with their authors, which CC BY asks for.

Import is done by the browser too (`dataset-archive.ts`, `dataset-import.ts`): it opens the ZIP, creates the missing
classes and a draft, and uploads the photos as if they were added by hand, so the same checks and cleaning apply. Our
own archive and any COCO archive with the photos inside will do.

## Files of deleted things

Deleting a photo or a dataset writes its files and the folder of its manifests (one for each time the
dataset was ready) to the `leftovers` table in the same transaction. A background job deletes them within a minute and tries again every 10 minutes while storage
is down. An upload link works for 15 minutes, also after the photo was cleaned or deleted, so the
original is deleted once more an hour after the photo was started.

A wanted thing (`kind: wanted`) waits until the catalogue has photos of it. Then the thing becomes `Ready` with the class of
the catalogue, and `WantedThingCollected` (`catalog.dataset-events`) tells the configurations it is in.

Every deleted dataset emits `DatasetDeleted` (`catalog.dataset-events`), so other services delete what they made of it.
`UserDeleted` (`identity.user-events`) deletes the person's datasets the same way, their own classes and photo consent.

A photo earns a discount once. So when an approved dataset is deleted, the perceptual hashes of its photos stay in
`rewarded_photos` (64 bits each, no picture can be made of them) until the account is deleted.

An upload that was not cleaned within a day goes: if nobody finished it, without a trace; if media never answered, the
photo is `Rejected` with `NotProcessed`.

### Cleaning results from media

```
media ──ImageProcessed / ImageRejected──► Kafka media.image-events ──► catalog inbox (idempotent)
```

- `ImageProcessed`: status `Processed`; the links now point at the clean copy (`<key>.clean`, no EXIF/GPS, faces
  blurred) and the 256 px preview (`<key>.thumb`). The perceptual hash is compared with the dataset's other photos;
  a distance of 5 bits or less marks the photo as a duplicate of the earliest look-alike (`duplicateOf`), shown to the
  person but not deleted. When the earliest one is deleted, its copies are compared again.
- A personal item needs three different pictures: one file sent three times counts once and goes to the device once.
- `ImageRejected`: status `Rejected` with a reason (`Unreadable`, `TooSmall`, `TooLarge`, or catalog's own `NotProcessed`); nothing is downloadable.
- A result for a photo that was deleted meanwhile removes the clean copy and the preview, so no file is orphaned.
- Results only move a photo out of `Uploaded`, so a replayed or late event changes nothing.

Errors are problem details with a stable `code` (e.g. `InvalidClassKey`, `ClassKeyTaken`, `ClassNotFound`) that the web app translates.

Rules worth knowing:
- No class without photos: a library class comes with the ready-made dataset, and a dataset becomes `Ready`
  only when every class of it is marked on at least one photo.
- A class key is a lowercase slug and becomes the model label, so it must be unique among the classes one user can pick (library + own).
- Another user's dataset or personal class answers `404`, never `403`, so ids cannot be probed.
- Names sort and search in Ukrainian order, ignoring case (PostgreSQL ICU collation `uk-x-icu`).
- The service checks access tokens itself with identity's JWKS (`SensePath.ServiceDefaults`), even behind the gateway.

```bash
dotnet test                       # unit + integration (PostgreSQL and SeaweedFS in Testcontainers)
dotnet run --project src/SensePath.Catalog.Api   # needs PostgreSQL and identity (Jwt:JwksUrl)
```

Layers: `Domain` (rules) ← `Application` (use cases, `ICatalogStore` port) ← `Infrastructure` (EF Core adapter) ← `Api` (HTTP).
