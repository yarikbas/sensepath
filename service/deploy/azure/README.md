# Azure (AKS)

The cloud copy of the local cluster: one small AKS cluster runs the same umbrella chart with
`values-azure.yaml`. Images come from `ghcr.io/yarikbas/sensepath-*` (pushed by each service's CI on
`main`), the site is public over HTTPS, and nothing else changes.

```
Internet ──HTTPS──> managed NGINX (application routing add-on, <name>.<region>.cloudapp.azure.com)
                      └─> web (nginx: app, /api -> gateway, photo links -> storage) -> services
          ──HTTP:8080─> Label Studio (own public name <name>-labels.<region>.cloudapp.azure.com)
```

## What you need once

1. **Azure for Students** activated, then `az login` (Azure CLI with Bicep: `az bicep install`),
   plus `kubectl` (`az aks install-cli`) and `helm`.
2. **A GitHub token that can read the images** (the repository is private, so its packages are too):
   GitHub → Settings → Developer settings → Personal access tokens (classic) → `read:packages`.
3. Images on `main`: merge the PRs first, so every service's CI has pushed `:latest`
   (or pass `TAG=<commit sha>`).

## Create or update

```bash
GHCR_USER=yarikbas GHCR_TOKEN=<token> ACME_EMAIL=<your email> service/deploy/azure/up.sh
```

```powershell
$env:GHCR_USER='yarikbas'; $env:GHCR_TOKEN='<token>'; $env:ACME_EMAIL='<your email>'
./service/deploy/azure/up.ps1
```

The script creates the resource group and cluster (`main.bicep`), gives the ingress a public name,
installs cert-manager with a Let's Encrypt issuer, stores the GHCR token as a pull secret and installs
the chart. The random public name is kept in `service/deploy/azure/.name` (not committed) so later
runs update the same site. Running it again is safe.

## Cost (student credit)

One `Standard_B2ms` node (2 vCPU, 8 GB) runs the whole stack; the AKS control plane is the free
tier. Stop the cluster when you do not need it, and start it before the demo:

```bash
az aks stop  -g sensepath -n sensepath
az aks start -g sensepath -n sensepath
```

Delete everything: `az group delete -n sensepath`.

## Inside the cluster

- Letters (registration confirmations) stay in Mailpit: `kubectl -n sensepath port-forward svc/mailpit 8025`.
  For real email, set `identity.env.Email__SmtpHost`, `Email__SmtpPort`, `Email__Username`,
  `Email__Password` and `Email__Security`.
- Grafana: `kubectl -n sensepath port-forward svc/lgtm 3000`.
- Label Studio admin password: `kubectl -n sensepath get secret labelstudio-admin -o jsonpath='{.data.password}' | base64 -d`.
- The first admin: register on the site with `ADMIN_EMAIL` (defaults to `ACME_EMAIL`); that account
  gets the `admin` role and can hand out roles on `/admin/users`.

## Training models

The cloud has no GPU and no pretend trainer: trainings wait for a connected computer. As an admin open
Settings → "Where to train models", connect the GPU PC as a server and run the shown command on it
([ml-worker](../../ml-worker/README.md#connected-computer)).

## Not done yet (on purpose)

- Managed PostgreSQL, Event Hubs (Kafka) and Blob Storage: the adapters allow it, but the in-cluster
  versions cost nothing extra on the student credit.
- Key Vault for secrets: the chart's generated Kubernetes secrets are used, as on kind.
