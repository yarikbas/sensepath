# SensePath device agent

Keeps the wearable's model and settings up to date and refuses anything that SensePath did not sign.

```
website: Devices → "Get a code" ──▶ sensepath-agent pair 482913
                                        │  device token, owner, trusted signing keys (only now, never again)
                                        ▼
sensepath-agent watch ──▶ GET  /device/package         (204 = nothing yet)
                      ──▶ GET  /device/packages/<id>/file
                          check SHA-256 → report "downloaded" → verify signature and every file → install → report "installed"
                          anything wrong → report "failed" with the reason; the current package keeps running
                          a lost "installed" report → sent again by the next check
```

Offline: download the zip on the website (Packages page), copy it to the device by cable or USB stick,
then `sensepath-agent import <file>`. The same checks apply. To go back to an older package, add `--older`.

## What "verified" means

1. `manifest.sig` is a valid Ed25519 signature of `manifest.json` by a key the device trusts. It takes these keys from
   the service once, when it is paired. Somebody who breaks into the service later cannot add their own key.
   After SensePath changes its key, pair the device again.
2. Every file listed in the manifest is there and has the listed SHA-256.
3. Nothing else is in the zip, and no path leaves the package folder.
4. The manifest format is one this agent understands.
5. The package was made for the account the device is paired with.
6. It is not older than the installed one, so nobody can bring back a model with a known fault. Only `import --older` can.

## Files on the device (`~/.sensepath`)

| Path | What |
| --- | --- |
| `token` | device token (owner-only permissions) |
| `device.json` | device id and its owner's id |
| `keys/<key id>.pem` | trusted signing keys, from the moment of pairing |
| `packages/<id>/` | unpacked packages: the current one and the previous one |
| `current.json` | the package the runtime uses (switched with an atomic rename) |
| `running.json` | written by the runtime: the package it has loaded, which is never removed, and one that did not start: the website hears of it |
| `refusal.json` | the package that did not start, once the website knows about it |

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
