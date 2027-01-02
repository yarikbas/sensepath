# devices

Device settings, pairing of wearables, signed packages and the delivery log.

| Endpoint (through the gateway: `/api/devices/...`) | Who | What |
|---|---|---|
| `GET /config`, `PUT /config`, `GET /config/history` | user | Settings: language, voice, speech rate, volume, how uncertainty and direction are spoken, confidence threshold, active classes, joystick mapping. Every save is a new version. |
| `GET /visible-devices` | user | Wearables in the caller's network on which somebody has just pressed "connect" (`id`, `name`, `visibleUntil`) |
| `POST /visible-devices/{id}/pair` | user | Take one of them. `404`: no longer visible, another network, or somebody else was first |
| `GET /devices`, `DELETE /devices/{id}` | user | Paired wearables; delete revokes the device's token |
| `GET /models` | user | Models an admin published (from `training.model-events`): the caller's own and the shared ones, with the names their owners gave to the classes, the purpose, the author (shared models only) and how many things each model found on the check photos |
| `GET /configurations`, `POST /configurations`, `PUT` and `DELETE /configurations/{id}` | user | What the wearable recognises, under a name the person gave: a ready model, `things` (class keys of the catalogue) and `items` (own things). `409 ConfigurationNameTaken`: names of one person differ. `changedFrom` (the `updatedAt` that was changed) in a `PUT` answers `409 ConfigurationChanged` when there is a newer version. `unknown`: classes the ready model does not know, so a device cannot look for them yet |
| `POST /packages` `{configurationId}` or `{modelId}` | user | Request a package with the current settings version (`202`): a configuration with its things only, or a model with all it knows and every own thing. `409 NothingKnown`: the model knows none of the things yet |
| `GET /packages`, `GET /packages/{id}/file` | user | Package status (`Requested`, `Ready`, `Failed`, `Removed`), the personal items in it, and the zip |
| `GET /deliveries` | user | What each device downloaded or installed |
| `GET /support/people/{id}` | support, admin | Whether the person's devices are online, and the name and state of their newest package. No items, photos or settings |
| `POST /device/visible` `{name}` | wearable | Become visible for 3 minutes; the answer has the name people see and a secret (rate limited per address). A paired wearable sends its token, and its old record is revoked when somebody takes it |
| `GET /device/visible`, `DELETE /device/visible` | wearable, with the secret | `visible`, `paired` (with the device and its owner) or `expired`; `DELETE` ends it earlier |
| `GET /device/package` | wearable | Newest ready package and whether it is installed; `204` when there is none, or when the subscription has ended and it is not installed yet |
| `GET /device/packages/{id}/file`, `POST /device/packages/{id}/report` | wearable | Download (logged) and report `installed` / `failed` |
| `GET /device/signing-keys` | wearable | Public keys the packager signs with (`keyId`, `pem`), read from `device-packages/keys/`. A wearable asks once, after pairing |

Wearables send `Authorization: Device <token>`. Only a SHA-256 hash of the token is stored.

## Pairing without a code

```
person presses the button ──► wearable ──POST /device/visible──► devices (name, network, SHA-256 of the secret)
website ──GET /visible-devices──► the same network? ──► "SensePath" ──POST …/pair──► the secret becomes the device token
wearable ──GET /device/visible──► paired
```

"The same network" is the public address the gateway reports, or the first 64 bits of an IPv6 one. A mobile operator or a
dormitory may have many people behind one address, so names in one network differ ("SensePath 2") and the wearable says its own aloud:
the person takes the one they hear. The addresses are deleted about an hour later ([ADR-0012](../../docs/adr/0012-pairing-by-network.md)).

## Configurations

A ready model never changes for others: what a person adds or leaves out is saved in their configuration, and `revision` grows with
every change of the model or the things (a new name changes nothing on the wearable). A package names the configuration and its revision, so a page can tell what the wearable has from what is saved.
The classes to call out come from the configuration when the package is requested; `activeClasses` of the settings stays as it is.

Things the model does not know are learned in the cloud (`IModelTrainer`). **Until there is a training server `PretendTrainer`
stands in**: it is ready after `Training:PretendFor`, teaches nothing, and every answer says `demo: true`. When it is ready,
`ConfigurationTrained` (`devices.configuration-events`) tells the others.

## Flow

```
catalog ──DatasetReady (catalog.dataset-events)──► devices: how people call the classes (`my-cup` → «моя чашка»)
training ──ModelPublished / ModelUnpublished (training.model-events)──► devices: models for packages
user ──POST /packages──► PackageRequested (devices.package-requested, outbox) ──► packager
packager ──PackageBuilt | PackageFailed (packager.package-events)──► devices: package Ready / Failed
wearable ──GET /device/package, file, report──► delivery log
catalog ──DatasetDeleted (catalog.dataset-events)──► devices: packages with photos of that item are Removed, configurations go on without it
catalog ──WantedThingCollected (catalog.dataset-events)──► devices: the class of the catalogue takes the place of the thing that was only wanted
identity ──UserDeleted (identity.user-events)──► devices: everything about the person goes
```

A package without an answer for a day is `Failed`; if the packager finishes it later after all, it becomes `Ready`.
A `Removed` package has no file any more. If it was the newest one, the wearable gets `204` and keeps what it has,
instead of going back to an older package.
Package files are streamed through the service (not signed links), so only the owner and their paired devices get them.
Without a trial or subscription settings cannot be saved and packages neither built nor downloaded
(`402 SubscriptionRequired`); the wearable keeps working with what it has.
