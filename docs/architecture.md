# SensePath — Architecture

Status: draft v0.1 (2026-11-29). Decisions come from the interview recorded in `CONTEXT.md` §11.
Guiding principle: **design for the final product**. Everything external (cloud, GPU provider, labeling tool, speech engine, storage, broker) sits behind an interface + adapter, so later versions add adapters instead of rewriting code.

## 1. What we are building

| Part | Purpose | Folder |
|---|---|---|
| **SensePath Service** | Web platform where a user (blind person, helper, or volunteer) registers, builds or picks a dataset, labels it, trains a recognition model for *their* objects (incl. personal items: "my keys" vs "mom's keys"), edits device configuration (also by voice), and gets a signed package for the device. Admin/support manage users, review labels, run trainings, publish models, handle tickets, view statistics. | `service/` |
| **SensePath Device** | Wearable assistant for fully blind users: camera (now Luxonis OAK-D S2), compute unit (now a laptop, later a single-board computer), joystick, audio. Works offline. Pulls packages from the service. | `device/` |

Coursework scope (web technologies, due 2027-01-03, demo week of 2027-01-11): the **service** plus a minimal `device-agent` that proves a package really runs on the OAK-D S2.

## 2. Roles

A person may have several roles. The site works in one **mode** (one of these roles) at a time and shows only what that mode needs.

| Role | Given by | Can do |
|---|---|---|
| `user` | registration | Uses a device: personal items, device settings (also by voice), devices, packages, buying the device, subscription, own tickets. |
| `helper` | first switch to the mode | A sighted helper or volunteer: training datasets, the catalogue, trainings, models, where to train, subscription and contributions, own tickets. |
| `annotator` | admin; a person can ask for it on `/settings/mode` | One random photo at a time (`/labeling`): draws boxes, also around other things of the catalogue, refuses the photo or corrects a class name; the history of own decisions; own tickets. |
| `support` | admin | Tickets: answer what waits, the history, frequent questions and ready replies; read-only list of users. |
| `admin` | admin | Overview (what waits, main numbers, journal of admin actions), people and roles, blocking an account, taking models down with a reason, prices, ticket queue, statistics by day. |

Everybody starts as `user`. The mode is switched on `/settings/mode` (from the profile or by voice) and remembered per person in the browser; the first switch to `helper` adds the role. Staff roles come only from an admin, and staff start in their staff mode. The data of the other modes stays. The web app follows the mode: `core/auth/access.ts` says who sees which part, and `core/site-map` lists every page once, so that the menu, the routes, the voice commands and the answers of the assistant always agree; the servers follow the roles: the gateway (a policy per service) and each service (`SiteRoles`, per endpoint and per kind of dataset). Not built: acting on behalf of a linked blind person.

A page offers at most five choices, because a person who listens has to remember them (only the admin's menu is longer). In the `user` mode the menu is home, device, support and profile. The rest is inside:

```
Home
Device          Community models
                My model            Items it recognises
                                    Add items       Upload my own / Choose from the provided ones
                Voice and controls
                My devices
                Packages
Support
Profile         Subscription, site mode, voice of the site, delete the account, sign out
```

## 3. Services

| Service | Language | Owns (own PostgreSQL DB unless noted) | Responsibility |
|---|---|---|---|
| `gateway` | C# (.NET 10, YARP) | — | Single public entry. JWT validation, routing, rate limiting, CORS, aggregated OpenAPI. |
| `identity` | C# (ASP.NET Core Identity) | users, roles, refresh tokens, helper links, device credentials | Registration, login, JWT (RS256) + JWKS, refresh tokens, roles. (Device pairing moved to `devices`: a wearable is not a user and gets its own token.) It knows the addresses, so it also sends the letters about news of `devices` and `support`. |
| `catalog` | C# | object classes, datasets, images (metadata), annotations, personal objects | Class library, dataset builder (classes of the catalogue and own ones together, import, export), personal items with reference photos, the annotators' check of photos. |
| `media` | **Rust** | — (stateless; files in blob storage; no outbox: results are deterministic, published before the offset commit, with event ids derived from the upload event) | Image pipeline: validate, strip EXIF/GPS, **automatic face blurring**, thumbnails, perceptual hash for duplicates. Photos that would need more memory than the pod has are refused from the file header, before decoding. The cleaned copy is a JPEG (PNG stays PNG). Rust is justified: CPU-heavy, high volume, small memory in Kubernetes. |
| `training` | C# | training jobs, runs, metrics, model registry | Queue of training jobs, scheduling to compute providers via `IComputeProvider`, status tracking, model versions with a name, a purpose and what was measured on them, publishing. |
| `ml-worker` | Python 3.12 | — | Pulls a job, downloads dataset, trains detector, evaluates, exports ONNX → OAK `.blob` (RVC2), uploads artifacts. Outside the cluster (the GTX 1050 PC, the user's laptop) it asks `training` for jobs over HTTPS with its own key (ADR-0009); inside it takes them from Kafka. Detector: YOLOX-Tiny 416×416. In the local cluster it runs a fake trainer (no GPU) so the whole path can be smoke-tested; its placeholders are too weak to be published. |
| `devices` | C# | device configs (versioned), devices, packages (metadata), delivery log | Config profiles (language, voice, volume, speech rate, joystick mapping, active classes), device registry with pairing by the same network (ADR-0012) and device tokens, package requests and delivery. |
| `packager` | Python | — | Builds the device package (detector as OAK `.blob` **and** ONNX, personal-item reference photos, labels, config, the names the device speaks, manifest) and signs it (Ed25519). Consumes `devices.package-requested`, writes `device-packages/packages/<id>.zip`, answers on `packager.package-events`. The signature covers `manifest.json`, which holds a SHA-256 of every other file. The same request always gives the same bytes. |
| `support` | C# | tickets, messages, recordings, frequent questions, ready replies | Support tickets between users and support/admin. A ticket is open (waiting for support), answered (waiting for the user) or closed; the owner's reply reopens it. Who of the team opens a waiting ticket holds it for a day and can hand it to a colleague; urgent tickets come first. Support can ask the admins about a ticket: they see the whole conversation, the owner sees none of it. The service also keeps the frequent questions, the ready replies and the sound of spoken messages. About a person, support sees the name, the state of the device, the name of the configuration (`GET /support/people/{id}` of `devices`) and earlier tickets, no photos or own things. Consumes `identity.user-events` to forget a deleted user; an answer of the team goes out on `support.ticket-events`. |
| `billing` | C# | plans, subscriptions, trials, payments, contribution credits | Monthly subscription (create/change/download configurations), free trial, sponsored subscriptions (a foundation pays for other users), contributor discounts (1 cent per uploaded labelled photo, 1 cent per verified annotation, transferable to someone else's subscription), payments through `IPaymentProvider` (our own test page by default, Stripe in test mode, LiqPay sandbox). Other services ask `billing` for entitlements via gRPC (`EntitlementsService/Check`, port 8081). Prices in US cents; trial 30 days by default. |
| `speech` | Python | — | Says any Ukrainian text with the voice of the site (HolosTTS): names of own things and configurations, answers of support, what nobody could record ahead (ADR-0013). The site asks through the gateway; nothing is stored or logged. |
| `web` | TypeScript, Angular 22 + Angular Material | — | Responsive site + installable PWA for phones (TalkBack/VoiceOver). Ukrainian UI via i18n (more languages later). The whole site is built around a voice assistant with one switch, the first element of every page (`core/assistant`). On the first visit it speaks at once and asks for the microphone; for those who refuse the site stays silent until they press the switch. It says what is on the page and what can be chosen, names every element that gets the focus (`core/narrator`), tells more after «детальніше про …», names the next step and answers prepared questions without a language model. Those who have their own screen reader can keep it and use only the voice commands. Voice control goes through the ports `SpeechInput`/`SpeechOutput` (Web Speech API adapters first): moving between pages, reading them aloud and every device setting work by voice. Fields of every page can be dictated and buttons pressed by voice (`core/dictation`), by the same names a screen reader says. Two things still need a key: allowing the microphone in the browser's own window and choosing a file. |

Contributions: uploads and verified annotations emit Kafka events that `billing` turns into contribution credits. Only photos that look like no approved photo count, and nobody earns by approving their own dataset.
Money: every change first locks the accounts it touches (`IBillingStore.LockAccountsAsync`), so simultaneous checkouts and provider notices wait for each other. A checkout nobody paid for a day is closed within the hour and its discount comes back; the payer can also cancel it at once. A later success still counts. A success with another amount or currency does not. When all the money is returned, the months it bought end at once and the used discount comes back; a part of it changes nothing but the record.

Statistics for the admin dashboard: each service answers `GET /admin/stats?from=&to=` (role `admin`, UTC days, 30 days without dates, 366 at most; one implementation in `SensePath.ServiceDefaults`) with `{ counters: {name: number}, daily: {name: [{day, value}]} }` from its own database; `gateway` asks all of them in parallel with the admin's token on `GET /api/admin/stats` and lists any that did not answer within 5 s as `unavailable` (no shared database). The site makes the CSV file of a report from the same answer.

## 4. Communication

- **Browser → gateway:** REST/JSON over HTTPS, OpenAPI documented.
- **Service → service (queries/commands that need an answer):** **gRPC** (HTTP/2, Protobuf) — faster and strictly typed.
- **Events (something happened):** **Kafka**. Example topics: `media.image-processed`, `catalog.dataset-ready`, `training.job-requests`, `training.worker-events`, `training.model-events`, `devices.package-requested`, `devices.configuration-events`, `support.ticket-events`, `packager.package-built`, `identity.user-events` (`UserRegistered`, `UserDeleted`).
- **Reliability:** transactional **outbox** in each producing service (event written in the same DB transaction, relayed to Kafka), **idempotent consumers** (processed-message table). While something around is down, an event waits; one that fails by itself 5 times is set aside in the service's `dead_letters` table, so it does not stop the events behind it (how to send it again: `service/building-blocks/dotnet/README.md`); the admin overview says how many there are. Sent events are deleted after 7 days, handled ones and dead letters after 30.
- **A deleted account stays deleted:** services with data of people remember the id for 30 days (`deleted_people`), so neither its last access token nor a late event brings anything back.
- **Nothing hangs for ever:** a training without a finished epoch or a sign from its computer for a day, a request nobody took for a week and a package without an answer for a day fail by themselves.
- **Contracts:** all Protobuf files (gRPC + event payloads) live in `service/contracts/`, generated for C#, Python and Rust; `buf breaking` in CI prevents breaking changes.
- **Big files** (images, models, packages) never go through Kafka/gRPC — only blob references; clients up/download via short-lived pre-signed URLs.

## 5. Key flows

1. **Upload photo:** web → gateway → catalog (refuses without the person's photo consent; creates record, returns pre-signed URL) → browser uploads to blob → `media` processes → `media.image-processed` → catalog marks image ready.
2. **Dataset → model:** user composes dataset (classes of the catalogue + own photos) → annotators check the own photos on the site, a random one at a time: draw boxes, refuse bad ones, correct class names; their decision is final. Boxes of catalogue classes that are not in the dataset stay out of its manifest and serve only the catalogue. If the owner agreed, the checked photos join the catalogue → `DatasetReady` on `catalog.dataset-events` → user requests training → `training` queues job (`TrainingRequested`) → `ml-worker` trains and reports progress → `TrainingSucceeded` with metrics → model version in registry → the owner signs it and releases it for everyone (`ModelPublished`). Nobody approves it: the measured quality on photos the model has not seen decides (at least 70 % right, at least 50 % found). An admin can take a model down with a reason that the owner sees. The signature is chosen at that moment and need not be the name of the account; it leaves `training` only while the model is released.
3. **Personal item:** user makes a dataset of kind "personal" with one class ("keys") and at least 3 photos of "my keys" → media cleans them → "Item ready" emits `PersonalItemReady` on `catalog.dataset-events` → devices adds the owner's items of the model's classes to every package request → packager puts the photos in the package → the device turns them into reference vectors at start (no retraining, no server-side model). An item of a kind the model does not know is left out, and the site says so on the item, in the lists and before a package is built (`core/devices/own-items`).
4. **Package:** user picks model + config → `devices` requests → `packager` builds and signs → device downloads.
5. **Device delivery:** (a) online — `device-agent`, paired from the website after a press on the device (ADR-0012), polls the API and downloads new packages; (b) offline — user downloads the `.zip` from the site, copies it to the device by cable/USB, agent imports it. Both verify the signature with the keys the device took when it was paired, the owner, and that the package is not older than the installed one. Downloading needs a subscription.
6. **Deleting a dataset:** catalog deletes the photos and the labels and emits `DatasetDeleted` → `training` stops its trainings and deletes their files and models (`ModelUnpublished`); `devices` deletes the built packages that contain photos of that personal item (status `Removed`). Packages without such photos keep working.
7. **Deleting an account:** the person confirms with three words from a letter (section 8) → `identity` deletes the account and emits `UserDeleted` in the same transaction → `catalog`, `training`, `devices`, `billing` and `support` each delete what they hold about the person. Files go first and their rows last, so a failure is simply tried again. Paid and refunded payments stay for the books with an id that no longer belongs to anybody. An access token already issued keeps working for up to 15 minutes; events with the person's email leave the outbox and Kafka within a week, backups after 14 days.
8. **Blocking an account:** an admin blocks an account → `identity` revokes its web refresh tokens and emits `UserBlocked` (topic `identity.user-events`), and `UserUnblocked` on unblock → `training` and `devices` refuse the owner's connected computers and wearable devices while the block stands and restore them on unblock. Each event carries the time of its transition, and each service keeps one state row per owner, so a late or out-of-order event cannot flip the state back. A blocked owner's connected training computer is refused with **403** (not 401): its key is still valid, so the program waits and retries and resumes on its own after unblock, and the computer is not counted when routing other people's trainings. A job the computer was already running for someone else is failed when the block is applied (as a disconnect would), so that person's training reroutes instead of hanging until the inactivity sweep. **Scope:** the block stops the site from serving the owner, not the hardware they already have — an **already-installed device keeps working offline** (local search and reading continue from the installed package); it only stops receiving new packages while blocked and resumes them after unblock **without re-pairing**. A device the owner disconnected themselves stays disconnected. As with other identity changes, an access token already issued keeps working for up to 15 minutes. On upgrade, `identity` re-emits the block for every account already blocked (idempotently, with its original time), so these services learn of blocks that predate their enforcement without an admin acting again.
9. **News:** a model has learned (`ConfigurationTrained`) or support has answered (`TicketAnswered`) → `identity` sends a letter in the language of the account, with the answer itself or the way to the configuration. A person who is on the site hears the same news there after what they are doing now.

## 6. ML choices (behind adapters)

| Concern | Interface | First adapter | Note |
|---|---|---|---|
| Detector | `IDetectorTrainer` | YOLOX-Tiny (Apache-2.0), exported ONNX → `.blob` | Ultralytics YOLOv8/11 is AGPL-3.0 — unsuitable for a future commercial product without a licence. Other detectors that give finished boxes, such as a small transformer, run on the processor of the computer (ADR-0011). |
| Names of found things | `Namer` (`device/runtime`), `naming.py` (`ml-worker`) | the same DINOv2 with a linear head fitted after every training, carried in the metadata of `model.onnx` | YOLOX-Tiny finds places well and names them badly when there are few photos; a frozen general model names them better. Without a head the detector names things itself. |
| Personal items | `Matcher` port (`device/runtime`) | DINOv2 ViT-S/14 (Apache-2.0) as int8 ONNX, 22 MB, added by `packager` to packages with own things or with a head for it; colour histogram without it | The detector decides the kind, this second model decides whose it is: every patch of the detected crop is matched with the patches of the item cut out of its reference photos. Limits come with the model; one item names at most one object per frame. |
| OCR | — (ready models) | PaddleOCR's line detector + Tesseract (both Apache-2.0) on device | Not trained by the service. |
| Starter dataset | — | 13 household classes, 414 openly licensed photos with boxes, and a model trained on them; **no class without photos** | A new user has a working device package without collecting anything. UAH banknotes are not in it: the device tells them by their printed details (`device/runtime/README.md`). |
| More things | `ICataloguePacks` (`catalog`) | Packs of photos with boxes in an open Hugging Face dataset, read by range requests (ADR-0014) | Too big for git. People add these things to their datasets; the ready model does not know them. |
| Scene description | — | Built from detector output ("ahead: cup, keys") | No extra model. |
| Device speech | `ITts`/`IAsr` | Piper TTS (uk), Vosk (uk) | Offline. |
| Site speech | `SpeechOutput`, `LiveVoice` (web) | Recordings made ahead with HolosTTS (MIT), the same voice in `speech` for everything else | A browser voice only for other languages and as a fallback. |
| Compute | `IComputeProvider` + connected computers (ADR-0009) | A server computer (GTX 1050 PC) or the admin's own, chosen by an admin; other people see only a cloud service | Later: Azure GPU VM, RunPod, Kaggle. |
| Labeling | none | The site's own box editor, stored by `catalog` | Label Studio had its own accounts, its own look and needed a second review. |
| Face blurring | `FaceDetector` (Rust trait in `media`) | YuNet (OpenCV Zoo, MIT, 230 KB ONNX) run by `tract` (pure Rust) | No native ONNX runtime in the container. The photo is looked at whole and in overlapping parts, each turned four ways, because the model misses small, sideways and upside-down faces. Faces are pixelated in coarse blocks, which cannot be undone. |

**How a model is checked.** After the training ml-worker runs it on the fifth of the photos it did not learn from and counts, for
every class, how many objects there are, how many it found and how many times it named the class, at the certainty from which
the device speaks (0.5) and with the device's own suppression of doubles. Precision, recall and F1 follow from these counts;
mAP (at IoU 0.5, 0.75 and 0.5:0.95), the counts at other certainties and what was taken for what come with them
(`ModelEvaluation`). The maker sees everything, a person choosing a model hears "finds 8 of 11". These photos look like the
ones the model learned from, so real life is harder, and the site has to say so. The last epoch is kept, not the one
that did best on them, because that would flatter the model.

## 7. Data & storage

- PostgreSQL 17, one database per service (EF Core migrations in C#, Alembic not needed — Python services are stateless).
- Blob: `IBlobStorage` — S3 adapter first, SeaweedFS (S3 API) locally; Azure Blob Storage adapter for the cloud (decision 2026-12-02, MinIO stopped publishing community images).
- Backups (cloud): every night all databases and files go to a storage account outside the cluster, kept for 14 days (ADR-0010).
- Kafka: single-node KRaft broker locally (ADR-0008); in Azure Strimzi or Event Hubs (Kafka protocol), chosen by budget.

## 8. Security

- Passwords hashed by ASP.NET Core Identity; JWT access tokens (short) + rotating refresh tokens; JWKS for other services.
- **Signing in with spoken words.** Registration and every sign-in need a password and then a letter with three everyday words and no link; recovering a password and deleting the account use the same kind of letter. Each letter says what its words are for, and they work for nothing else (`LetterPurpose`). Letters go through `IEmailSender` (SMTP adapter; Mailpit locally); a letter in Ukrainian has a sound file that says the words, put together inside the service from recordings. The person says or types them on the site. The words are valid once, for 15 minutes and 5 attempts; only a hash is stored. An account gets at most 5 letters an hour for each purpose, so letters a stranger asks for do not use up the owner's letters for signing in. The words work only in the browser that asked for the letter, because it alone knows the id of the request (`codeId`), so words that somebody overheard or read on a locked phone open nothing elsewhere. After that the device stays signed in for 30 days.
- The password typed at a registration becomes the password of the account only with the words of that registration's letter, also when the address already had an account: whoever can read the mailbox can set a password anyway. So nobody can take over a stranger's address, and a lost letter is replaced by registering again. Wrong passwords are counted for an address together with the place they come from (5 in 15 minutes), not as a lockout of the account, so a stranger cannot lock the owner out. Later these letters move to a `notifications` service fed by Kafka events. The keys of ASP.NET Core Data Protection are in the database, encrypted with a certificate that is only in the cluster, so a stolen copy of the database cannot sign anything.
- Rate limits at the gateway: login, registration and letters are limited per client address (brute force); everything else per person, or per address before sign-in. The client address is the first one outside the cluster in `X-Forwarded-For`; the gateway passes only that address on to the services. A connected training computer has its own limit, so its photo downloads never block people at the same address.
- Refusals look alike in every service (`AddRequestErrors` in `SensePath.ServiceDefaults`): problem details with a stable `code` the web app translates. A body that cannot be read (broken JSON, an empty body, an unknown choice) is 400 `InvalidRequest`, in Development as well as in Production. A missing field or a value the database cannot store is 400, a simultaneous change is 409 `Conflict`. Only a real fault is 500.
- "Only one at a time" is guarded by the database, not by a check in code: a concurrency token on the status of a dataset and of a training, and a unique index that allows one active training per dataset.
- Technical error text and the computer that ran a training are shown only to an admin.
- A refresh token works once; a second use ends the session. Browser tabs therefore take turns, and of simultaneous requests one wins while the others get 409 and keep the session.
- Role-based authorization at gateway and inside each service (defence in depth).
- Device credentials separate from user tokens; packages signed with Ed25519, device verifies before activation. It learns the public key once, at pairing, so a broken-into server cannot make it trust another one; after a change of the key devices are paired again.
- EXIF/GPS stripped and faces blurred on every image; consent to photo processing is asked once, before the first upload, and kept with its date; an upload that was not cleaned lives for a day at most; files of deleted photos and datasets are deleted in the background, again and again until storage confirms; deleting an account deletes the person's data in every service (section 5); a model is for its owner only until the owner shares it.
- "Not a medical device" disclaimer at registration and in the device greeting on first start only.
- Repository is public (since 2026-12-22): no secrets, private details or steps to exploit an open problem in commits, pull requests or docs.
- Secrets: Kubernetes secrets, generated on the first install or typed by the person who installs. Each part gets only what it needs: the backup key cannot delete.
- A public site refuses to install with stand-ins (test mailbox, pretend trainer), mixed versions or without backups (ADR-0010).

## 9. Observability

OpenTelemetry SDKs in every service → OTel Collector → Prometheus (metrics), Loki (logs), Tempo (traces) → Grafana dashboards. Trace id propagated through HTTP, gRPC and Kafka headers.

## 10. Deployment

- **Kubernetes everywhere.** Local: `kind` cluster + Helm charts + Tilt for fast rebuilds. Cloud: **AKS** (Azure for Students), images in GitHub Container Registry.
- In Azure everything still runs in the cluster, on one 8 GB node behind Traefik; only the backups use a managed service (ADR-0010). Swapping a component for a managed one is configuration only, thanks to adapters.
- Every commit on `main` gets a complete set of images with the commit as the tag; a release is one such tag.
- One Helm umbrella chart `service/deploy/helm/sensepath` (local infrastructure inside it, ADR-0008); each service has its own chart in `service/<name>/chart` built on the `sensepath-lib` library chart; values per environment (`local` = defaults, `azure`).
- The web pod (nginx) serves the PWA and proxies `/api` to the gateway, so the browser talks to one origin. It also sends the security headers: a Content-Security-Policy that allows only our own scripts, fonts and pictures, no framing by other sites, HTTPS only. Fonts and icons are part of the build, so the site asks no other company for them and opens without a network.

## 11. Engineering conventions

- **Language:** all code, comments, docs, commits in English; UI in Ukrainian (i18n-ready).
- **TDD:** red → green → refactor. Unit tests first; integration tests with Testcontainers (real PostgreSQL, Kafka, SeaweedFS); Playwright end-to-end for key flows; Protobuf contract checks.
  - C#: xUnit + Shouldly (FluentAssertions v8 is commercial) + NSubstitute; Python: pytest; Rust: `cargo test`; Angular: Jest/Vitest + Testing Library.
- **Internal structure of C# services:** Clean Architecture — `Domain`, `Application`, `Infrastructure`, `Api` projects; ports/adapters.
- **Repo:** monorepo, each service self-contained (own build, Dockerfile, tests, Helm sub-chart) so it can be split into its own repo later.
- **Git:** Conventional Commits; `main` protected; short-lived feature branches; PRs with CI green.
- **CI:** GitHub Actions with path filters — only changed services build/test; image push to GHCR on `main`.
- **Decisions:** ADRs in `docs/adr/`.

## 12. Repository layout

```
sensepath/
  CONTEXT.md
  docs/            architecture.md, plan.md, adr/
  service/
    contracts/     protobuf (gRPC + events)
    gateway/  identity/  catalog/  training/  devices/  support/   (C#)
    media/         (Rust)
    ml-worker/  packager/  speech/   (Python)
    web/           (Angular)
    deploy/        helm/, kind/, Tiltfile, otel/, grafana/
  device/
    agent/         (Python: pairing, package sync, signature check)
    runtime/       (Python: OAK-D S2 pipeline, search, OCR, TTS, joystick)
  prior-work/      (university labs — keep out of git, see open questions)
```

## 13. Resolved / open questions

- Laptop RAM: 32 GB — the full stack (kind + Kafka + PostgreSQL + Grafana) runs locally on the HP 250 G10. Training runs on the GTX 1050 PC or, if chosen in the settings, on the laptop's CPU.
- `prior-work/` is excluded from git via `.gitignore`.
- Open: which Azure services the student subscription covers — check after activation.
