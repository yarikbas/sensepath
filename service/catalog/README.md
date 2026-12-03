# catalog

Object classes ("keys", "500 UAH") and datasets (a user's collection of photos for chosen classes, the input for training).

| Endpoint (behind the gateway at `/api/catalog`) | What |
|---|---|
| `GET /classes` | Library classes plus the caller's own, ordered by name |
| `POST /classes` `{key, name, library?}` | Personal class; `library: true` needs the `admin` role |
| `DELETE /classes/{id}` | Only if no dataset uses it (`409 ClassInUse`) |
| `GET /datasets?search=&status=&sort=&page=&pageSize=` | Caller's datasets. `sort`: `name`, `-name`, `updatedAt`, `-updatedAt` (default), `createdAt`, `-createdAt` |
| `GET/PUT/DELETE /datasets/{id}`, `POST /datasets` `{name, description?, classIds}` | Only a `Draft` can be changed (`409 DatasetLocked`) |
| `POST /datasets/{id}/images` `{contentType, fileName?}` | Starts a photo upload: returns a signed `uploadUrl` (15 min) |
| `POST /datasets/{id}/images/{imageId}/complete` | Checks the file in storage, marks it uploaded, publishes `ImageUploaded` (`409 UploadMissing` if not uploaded) |
| `GET /datasets/{id}/images`, `DELETE /datasets/{id}/images/{imageId}` | Photos with signed `downloadUrl` (10 min); delete removes the file too |

### Photo upload

```
browser ──POST images──► catalog: record (AwaitingUpload) + signed PUT link
browser ──PUT file─────► http://localhost:8080/catalog-images/... ──nginx──► SeaweedFS (S3)
browser ──POST complete► catalog: HEAD object → size/type check → Uploaded + ImageUploaded (outbox) ──► Kafka ──► media
```

- Files never pass through the services; the signed link allows exactly one key and one content type, for 15 minutes.
- JPEG, PNG and WebP up to 15 MB. A file that is too large is deleted on `complete`.
- Storage sits behind `IBlobStorage`; the S3 adapter (`Storage:*` settings) works with SeaweedFS, AWS S3 and other S3-compatible stores.

Errors are problem details with a stable `code` (e.g. `InvalidClassKey`, `ClassKeyTaken`, `ClassNotFound`) that the web app translates.

Rules worth knowing:
- A class key is a lowercase slug and becomes the model label, so it must be unique among the classes one user can pick (library + own).
- Another user's dataset or personal class answers `404`, never `403`, so ids cannot be probed.
- Names sort and search in Ukrainian order, ignoring case (PostgreSQL ICU collation `uk-x-icu`).
- The service checks access tokens itself with identity's JWKS (`SensePath.ServiceDefaults`), even behind the gateway.

```bash
dotnet test                       # unit + integration (PostgreSQL and SeaweedFS in Testcontainers)
dotnet run --project src/SensePath.Catalog.Api   # needs PostgreSQL and identity (Jwt:JwksUrl)
```

Layers: `Domain` (rules) ← `Application` (use cases, `ICatalogStore` port) ← `Infrastructure` (EF Core adapter) ← `Api` (HTTP).
