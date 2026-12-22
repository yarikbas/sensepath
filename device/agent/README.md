# SensePath device agent

Keeps the wearable's model and settings up to date and refuses anything that SensePath did not sign.

```
website: Devices → "Get a code" ──▶ sensepath-agent pair 482913
                                        │  device token + trusted signing keys
                                        ▼
sensepath-agent watch ──▶ GET  /device/signing-keys   (keys first: a rotated key arrives before packages use it)
                      ──▶ GET  /device/package         (204 = nothing yet)
                      ──▶ GET  /device/packages/<id>/file
                          check SHA-256 → report "downloaded" → verify signature and every file → install → report "installed"
                          anything wrong → report "failed" with the reason; the current package keeps running
                          a lost "installed" report → sent again by the next check
```

Offline: download the zip on the website (Packages page), copy it to the device by cable or USB stick,
then `sensepath-agent import <file>`. The same checks apply.

## What "verified" means

1. `manifest.sig` is a valid Ed25519 signature of `manifest.json` by a key the device trusts.
2. Every file listed in the manifest is there and has the listed SHA-256.
3. Nothing else is in the zip, and no path leaves the package folder.
4. The manifest format is one this agent understands.

## Files on the device (`~/.sensepath`)

| Path | What |
| --- | --- |
| `token` | device token (owner-only permissions) |
| `device.json` | device id |
| `keys/<key id>.pem` | trusted signing keys |
| `packages/<id>/` | unpacked packages: the current one and the previous one |
| `current.json` | the package the runtime uses (switched with an atomic rename) |

## Commands

```bash
uv sync
uv run sensepath-agent pair 482913 --name "Окуляри"
uv run sensepath-agent sync
uv run sensepath-agent watch --every 300
uv run sensepath-agent import /media/usb/sensepath-hroshi-v3-1a2b3c4d.zip
uv run sensepath-agent status
```

`--service` (or `SENSEPATH_SERVICE`) defaults to `http://localhost:8080/api/devices`, the local kind cluster.

## Tests

```bash
uv run ruff check . && uv run ruff format --check .
uv run pytest
```
