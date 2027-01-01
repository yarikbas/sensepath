# Azure (AKS)

The cloud copy of the local cluster: one small AKS cluster runs the same umbrella chart with
`values-azure.yaml`. Images come from `ghcr.io/yarikbas/sensepath-*`, built for every commit on `main`
by the `images` workflow. Why it looks like this: [ADR-0010](../../../docs/adr/0010-small-public-cluster.md).

```
Internet ──HTTPS──> Traefik (<name>.<region>.cloudapp.azure.com, certificate from Let's Encrypt)
                      └─> web (nginx: app, /api -> gateway, photo links -> storage) -> services
every night: databases and files ──> a storage account outside the cluster
```

## In the browser

Nothing to install: open [Cloud Shell](https://portal.azure.com/#cloudshell/) (Bash) in the Azure portal and paste

```bash
rm -rf sensepath; git clone --depth 1 -b main https://github.com/yarikbas/sensepath && bash sensepath/service/deploy/azure/cloud.sh
```

`cloud.sh` finds an allowed region and server size, asks for your email, the GitHub token and the mailbox (points 2 and 3
below), and runs `up.sh`. The same line updates the site later and asks nothing. If Cloud Shell closes in the middle,
paste it again. Stop and start the server with the buttons on the page of the cluster.

Use either this or the scripts below for one site, not both: they choose its public name differently (`NAME` sets it).

## What you need once

1. **Azure for Students** activated, then `az login` (Azure CLI with Bicep: `az bicep install`),
   plus `kubectl` (`az aks install-cli`) and `helm`.
2. **A GitHub token that can read the images**: GitHub → Settings → Developer settings → Personal access
   tokens (classic) → `read:packages`.
3. **A mailbox that sends the letters.** For Gmail: turn on two-step verification, then create an app password
   (Google Account → Security → App passwords). The script asks for it and keeps it only in the cluster.
   Never put it into a file of the repository or into a chat. [Gmail sends at most 500 letters a day](https://support.google.com/mail/answer/22839).
4. A green `images` workflow for the newest commit on `main`.

## Create or update

```bash
GHCR_USER=yarikbas GHCR_TOKEN=<token> ACME_EMAIL=<your email> service/deploy/azure/up.sh
```

```powershell
$env:GHCR_USER='yarikbas'; $env:GHCR_TOKEN='<token>'; $env:ACME_EMAIL='<your email>'
./service/deploy/azure/up.ps1
```

The script creates the resource group, the cluster and the storage account for backups (`main.bicep`),
asks for the mailbox (first run only), installs Traefik and cert-manager, and installs the chart. The random
public name is kept in `service/deploy/azure/.name` (not committed) so later runs update the same site.
Running it again is safe and renews the key for the backups, which is valid for a year.

- **The first admin:** register on the site with `ADMIN_EMAIL` (defaults to `ACME_EMAIL`); that account gets the
  `admin` role and can hand out roles on `/admin/users`.
- **Another mailbox:** run the script with `SMTP_USER` (and `SMTP_PASSWORD`, or type it when asked).
- **Another region or server size:** set `LOCATION` and `NODE_SIZE` before the first run. Azure for Students allows only a
  few regions (Azure portal → Policy → Assignments → "Allowed resource deployment regions") and not every size in them.
  Look for a size with 2 vCPU and 8 GB that is not Arm (no `p` after the number):
  `az vm list-skus --location <region> --resource-type virtualMachines --output table`. The first B-series (`Standard_B2ms`)
  is [closed for new subscriptions](https://learn.microsoft.com/azure/virtual-machines/migration/sizes/previous-gen-series-capacity-limitations).
- **Back to an older version:** `TAG=<commit on main>`. The database keeps its newer tables, so go back only over
  commits without migrations.

## Save the key

After the first run put this secret into a password manager. It is not in the backups on purpose:
whoever steals a copy of the data must not get the key too. Without `packager-signing` wearables refuse
packages from a new cluster until they are paired again.

```bash
kubectl -n sensepath get secret packager-signing -o yaml
```

To use it in a new cluster, delete the `resourceVersion`, `uid` and `creationTimestamp` lines, then
`kubectl create namespace sensepath` and `kubectl apply -f <file>` before you run `up.sh`.

## Backups

Every night at 01:00 UTC the CronJob `backup` copies all databases and files to the container `backups` of the
storage account, one folder per date. Every copy is a full one, so the account holds about 14 times the size of the
data. Azure deletes copies after 14 days. That is also how long a photo can
survive there after a person deleted it. The key in the cluster can add copies but not delete them.

```bash
kubectl -n sensepath get jobs                                              # did the last nights succeed?
kubectl -n sensepath create job backup-now --from=cronjob/backup           # before something risky
```

Put a copy back (replaces **all** databases with that night's state; files are added back, none are deleted):

```bash
kubectl -n sensepath scale deployment --all --replicas=0
helm template sensepath service/deploy/helm/sensepath -f service/deploy/helm/sensepath/values-azure.yaml --set-string global.imageTag=none --set-string backup.restoreFrom=2026-12-31 -s templates/restore.yaml | kubectl -n sensepath apply -f -
kubectl -n sensepath wait job/restore --for=condition=complete --timeout=30m
kubectl -n sensepath delete job restore
kubectl -n sensepath scale deployment --all --replicas=1
```

The smoke test does the same on kind for every pull request.

A copy also brings back what people deleted after that night. For accounts this must not happen, so save the list of
deleted ones **before** the restore (`identity` keeps it for a week):

```bash
kubectl -n sensepath exec postgres-0 -- psql -U postgres identity -c "copy (select * from identity.outbox_messages where position('identity.v1.UserDeleted'::bytea in \"Payload\") > 0) to stdout" > deleted-accounts.tsv
```

and delete them again after it, before the services start (`scale … --replicas=1`). The services then delete the rest:

```bash
kubectl -n sensepath exec -i postgres-0 -- psql -U postgres identity -v ON_ERROR_STOP=1 -c 'create temp table d (like identity.outbox_messages)' -c 'copy d from stdin' -c 'insert into identity.outbox_messages select "Id","Topic","Key","Payload","OccurredAt",null,0,null from d on conflict do nothing' -c 'delete from identity."AspNetUsers" where "Id"::text in (select "Key" from d)' < deleted-accounts.tsv
```

## Training models

The cloud has no GPU and no pretend trainer: trainings wait for a connected computer. As an admin open
Settings → "Where to train models", connect the GPU PC as a server and run the shown command on it
([ml-worker](../../ml-worker/README.md#connected-computer)).

## Cost and memory (student credit)

One `Standard_B2s_v2` node (2 vCPU, 8 GB, about 7 GB of it for pods) runs the whole stack; the AKS control plane is
the free tier. Stop the cluster when you do not need it, and start it before the demo:

```bash
az aks stop  -g sensepath -n sensepath
az aks start -g sensepath -n sensepath
```

While it is stopped no backups are made. Delete everything, **the backups too**: `az group delete -n sensepath`.

Grafana is off because it may take 2 GB. To look into a problem, run the last `helm upgrade` of `up.sh` with
`--set observability.enabled=true --set global.otelEndpoint=http://lgtm:4317`, then
`kubectl -n sensepath port-forward svc/lgtm 3000`.

## Checks without a cloud

`service/deploy/azure/check.sh` renders the chart as the script does. The chart itself refuses to install a
public site with the test mailbox, the pretend trainer, mixed versions or no backups
(`helm/sensepath/templates/public-site-checks.yaml`).

## Not done yet (on purpose)

- Managed PostgreSQL, Event Hubs (Kafka) and Blob Storage for live data: the adapters allow it, but the
  in-cluster versions cost nothing extra on the student credit.
- Key Vault for secrets: the chart's generated Kubernetes secrets are used, as on kind.
- Payments are a test: no money is taken (decision of 2026-12-22). `service/deploy/stripe.sh` shows them on Stripe's page in test mode ([billing](../../billing/README.md#stripe-in-test-mode)).
