# catalog

Object classes ("keys", "500 UAH") and datasets (a user's collection of photos for chosen classes, the input for training).

| Endpoint (behind the gateway at `/api/catalog`) | What |
|---|---|
| `GET /classes` | Library classes plus the caller's own, ordered by name |
| `POST /classes` `{key, name, library?}` | Personal class; `library: true` needs the `admin` role |
| `DELETE /classes/{id}` | Only if no dataset uses it (`409 ClassInUse`) |
| `GET /datasets?search=&status=&sort=&page=&pageSize=` | Caller's datasets. `sort`: `name`, `-name`, `updatedAt`, `-updatedAt` (default), `createdAt`, `-createdAt` |
| `GET/PUT/DELETE /datasets/{id}`, `POST /datasets` `{name, description?, classIds}` | Only a `Draft` can be changed (`409 DatasetLocked`) |

Errors are problem details with a stable `code` (e.g. `InvalidClassKey`, `ClassKeyTaken`, `ClassNotFound`) that the web app translates.

Rules worth knowing:
- A class key is a lowercase slug and becomes the model label, so it must be unique among the classes one user can pick (library + own).
- Another user's dataset or personal class answers `404`, never `403`, so ids cannot be probed.
- Names sort and search in Ukrainian order, ignoring case (PostgreSQL ICU collation `uk-x-icu`).
- The service checks access tokens itself with identity's JWKS (`SensePath.ServiceDefaults`), even behind the gateway.

```bash
dotnet test                       # unit + integration (PostgreSQL in Testcontainers)
dotnet run --project src/SensePath.Catalog.Api   # needs PostgreSQL and identity (Jwt:JwksUrl)
```

Layers: `Domain` (rules) ← `Application` (use cases, `ICatalogStore` port) ← `Infrastructure` (EF Core adapter) ← `Api` (HTTP).
