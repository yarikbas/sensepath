# ADR-0010: One small public cluster without stand-ins

Status: accepted (2026-12-22). Refines ADR-0005 for Azure.

## Context
The student credit pays for one node with 8 GB. The first cloud set-up reused the local stand-ins: letters stayed in Mailpit, a pretend trainer made placeholder models, Label Studio was public over plain HTTP, and all data lived on one disk without a copy. The managed NGINX add-on also hid the visitors' addresses, so the limit on password attempts counted everybody as one person. Ingress NGINX itself is no longer developed, and [Azure supported that add-on only through November 2026](https://learn.microsoft.com/azure/aks/app-routing-nginx-to-gateway-api-migration).

## Decision
- **The chart refuses stand-ins.** With `ingress.enabled` it does not install with Mailpit, unencrypted mail, the pretend trainer, a public Label Studio, mixed image versions or without backups. A mistake stops the installation instead of showing up later.
- **Traefik** as the entry, installed from its own chart, `externalTrafficPolicy: Local`. Only ordinary Ingress objects are used, so another controller can replace it.
- **Letters through an existing mailbox** (SMTP with STARTTLS). The person who installs types the password; it lives only in a Kubernetes Secret.
- **Label Studio is internal.** The team reaches it with `kubectl port-forward`; its storage key can read the photos and nothing else. (Removed on 25.12.2026: people draw the boxes on the site.)
- **Backups leave the cluster every night:** `pg_dump` of each database and `rclone` copies of the files to a separate storage account. The key cannot delete, a rule in Azure removes copies after 14 days. The smoke test restores a real copy.
- **One version for all services:** a commit on `main`. The `images` workflow builds the whole set for every commit.
- **Less memory:** no Valkey (nothing used it), no Grafana by default, no trainer in the cluster, `maxPods: 50`.

## Alternatives
- Managed PostgreSQL and Blob Storage for live data: built-in backups, but they use up the credit and need another storage adapter.
- A mail service (Azure Communication Services, SendGrid): better delivery, but needs an own domain.
- Velero for backups: copies whole disks, needs more memory and an exact twin of the cluster to restore.
- Label Studio behind the site's sign-in: the open-source edition has no single sign-on.

## Consequences
- Ordinary users do not draw boxes themselves in the cloud; the team does. The site says so.
- Up to one day of data can be lost. While the cluster is stopped there are no backups.
- One node: the site is down for a few minutes during updates of the node.
- A deleted photo stays in the copies for up to 14 days.
