# deploy

Runs the whole SensePath service on your computer in a local Kubernetes cluster ([kind](https://kind.sigs.k8s.io/)).

| Address | What |
|---|---|
| http://localhost:8080 | SensePath web app (API calls go through it to the gateway) |
| http://localhost:8025 | Mailpit: every letter the services send (e.g. the three words for signing in) |
| http://localhost:3000 | Grafana: traces (Tempo), logs (Loki), metrics (Prometheus) |
| http://localhost:8090 | Label Studio: drawing boxes on dataset photos. Sign in as `admin@sensepath.local`, password: `kubectl -n sensepath get secret labelstudio-admin -o jsonpath='{.data.password}' \| base64 -d`. A cluster made before this port was added must be re-created (`kind delete cluster --name sensepath`, then `up`). |

## One-time setup (Windows)

1. Install **Docker Desktop** and give it at least 8 GB of memory (Settings → Resources).
2. Install the tools:
   ```powershell
   winget install Kubernetes.kind Kubernetes.kubectl Helm.Helm
   ```
3. Optional, for the development loop: install **Tilt** (`iex ((new-object net.webclient).DownloadString('https://raw.githubusercontent.com/tilt-dev/tilt/master/scripts/install.ps1'))`).

## Start

From the repository root:

```powershell
.\service\deploy\up.ps1        # Windows
```
```bash
service/deploy/up.sh           # Linux / macOS / Git Bash
```

The first run takes about 10 minutes (it downloads images and builds the services). Later runs are faster.

### Development loop with Tilt

```bash
kind create cluster --config service/deploy/kind/cluster.yaml   # once
tilt up                                                          # from the repository root
```

Tilt rebuilds and redeploys a service when you change its files; its dashboard (http://localhost:10350) shows logs of every pod.

### Check that everything works

```bash
service/deploy/smoke-test.sh   # needs curl, jq, kubectl, helm and uv
```

This registers a user through the web origin, reads the letter from Mailpit, sets a password with the three words from it, reads the profile, uploads and labels a photo, tries the other services, trains a copy of the ready-made dataset with the program of a connected computer (a pretended training, no GPU), installs a package with the real device agent and lets the real runtime name the user's own keys on a photo, checks that their traces reached Tempo, and puts data back from a backup. The backup step restarts every service. CI runs the same script (`.github/workflows/deploy.yml`).

### Check an upgrade

The smoke test starts from nothing. `upgrade-test.sh` shows whether people keep what they had:

```bash
service/deploy/upgrade-test.sh prepare /tmp/upgrade   # with the older version installed
service/deploy/up.sh                                  # this version
service/deploy/upgrade-test.sh check /tmp/upgrade
```

A person of the older version comes back: the session and the password, photos, own keys, the paid month, settings, the ticket, the package byte for byte and the device that trusts it. Then the device gets a new package, which both its older programs (`DEVICE=<folder of the older device/>`) and the new ones have to understand: they name the own keys on a photo. No service may have put a message aside. CI does it from `main` for every pull request that changes a database, the packages or the chart, a release among them (`.github/workflows/upgrade.yml`).

### Pay with Stripe's test cards (optional)

Payments use SensePath's own test page. To see them on Stripe's page, still without money:

```powershell
.\service\deploy\stripe.ps1        # asks for a Stripe test key; "stripe.ps1 off" turns it off
```

Where to get a key: [billing](../billing/README.md#stripe-in-test-mode).

### Stop / remove

```bash
kind delete cluster --name sensepath
```

## What runs inside

| Component | Image | Why |
|---|---|---|
| `web` | `service/web` | Angular PWA on nginx; proxies `/api` to the gateway |
| `gateway` | `service/gateway` | The only entry to the services |
| `identity` | `service/identity` | Accounts, tokens, passwords set through a letter |
| `speech` | `service/speech` | Says what is not recorded with the voice of the site; about 0.5 GB of memory |
| `postgres` | `postgres:17-alpine` | One database + login per service; passwords generated on first install (`postgres-credentials` Secret) |
| `kafka` | `apache/kafka` | Events between services (single node, KRaft) |
| `mailpit` | `axllent/mailpit` | Fake mail server with a web UI |
| `lgtm` | `grafana/otel-lgtm` | OTel Collector + Prometheus + Loki + Tempo + Grafana |

Charts: `helm/sensepath` (umbrella + local infrastructure), `helm/sensepath-lib` (shared Deployment/Service template), and one chart per service in `service/<name>/chart`. See [ADR-0008](../../docs/adr/0008-local-infrastructure.md).

## Useful commands

```bash
kubectl -n sensepath get pods
kubectl -n sensepath logs deploy/identity -f
kubectl -n sensepath exec -it postgres-0 -- psql -U postgres -d identity
```
