#!/usr/bin/env bash
# Creates (or updates) SensePath on AKS and prints its address. Run from the repository root after
# `az login`. Needs: az (with bicep), kubectl, helm.
#
#   GHCR_USER=<github login> GHCR_TOKEN=<token with read:packages> ACME_EMAIL=<your email> \
#     service/deploy/azure/up.sh
#
# The first run asks for the Gmail address that sends the letters and its app password.
# Optional: RESOURCE_GROUP (sensepath), LOCATION (westeurope), CLUSTER (sensepath),
# NODE_SIZE (Standard_D2as_v5; any x64 size with 2 vCPU and 8 GB that your subscription may use),
# NAME (public name prefix, sensepath-<random>), TAG (commit on main, the newest one),
# ADMIN_EMAIL (registers as the first admin, defaults to ACME_EMAIL),
# SMTP_USER and SMTP_PASSWORD (replace the saved mailbox).
set -euo pipefail

: "${GHCR_USER:?GitHub login that can read the sensepath packages}"
: "${GHCR_TOKEN:?GitHub token with read:packages}"
: "${ACME_EMAIL:?email for certificate expiry notices}"
RESOURCE_GROUP=${RESOURCE_GROUP:-sensepath}
LOCATION=${LOCATION:-westeurope}
CLUSTER=${CLUSTER:-sensepath}
NODE_SIZE=${NODE_SIZE:-Standard_D2as_v5}
ADMIN_EMAIL=${ADMIN_EMAIL:-$ACME_EMAIL}
NAMESPACE=sensepath
STATE=service/deploy/azure/.name
if [[ -z ${NAME:-} ]]; then
  # Public names must be unique in the region; keep the first random one for later runs.
  [[ -f $STATE ]] || echo "sensepath-$(openssl rand -hex 3)" > "$STATE"
  NAME=$(cat "$STATE")
fi
HOST="$NAME.$LOCATION.cloudapp.azure.com"
if [[ -z ${TAG:-} ]]; then
  git fetch --quiet origin main
  TAG=$(git rev-parse origin/main)
fi
echo "Version $TAG (its \"images\" workflow on GitHub must be green)"

# A new subscription has these services switched off; for a used one this changes nothing.
for provider in ContainerService Compute Network Storage; do az provider register --namespace "Microsoft.$provider" --wait; done

az group create --name "$RESOURCE_GROUP" --location "$LOCATION" --output none
ACCOUNT=$(az deployment group create --resource-group "$RESOURCE_GROUP" \
  --template-file service/deploy/azure/main.bicep --parameters clusterName="$CLUSTER" nodeSize="$NODE_SIZE" \
  --query properties.outputs.backupAccount.value --output tsv)
az aks get-credentials --resource-group "$RESOURCE_GROUP" --name "$CLUSTER" --overwrite-existing
kubectl create namespace "$NAMESPACE" --dry-run=client -o yaml | kubectl apply -f -

# The mailbox that sends the letters: asked once, kept only in the cluster.
mail_changed=
if [[ -n ${SMTP_USER:-} || -z $(kubectl -n "$NAMESPACE" get secret identity-email --ignore-not-found -o name) ]]; then
  [[ -n ${SMTP_USER:-} ]] || read -rp "Gmail address that sends the letters: " SMTP_USER
  [[ -n ${SMTP_PASSWORD:-} ]] || { read -rsp "Its app password (nothing is shown while you type): " SMTP_PASSWORD; echo; }
  [[ -n $SMTP_USER && -n $SMTP_PASSWORD ]] || { echo "Without a mailbox nobody can register." >&2; exit 1; }
  kubectl -n "$NAMESPACE" apply -f - <<YAML
apiVersion: v1
kind: Secret
metadata: { name: identity-email }
stringData:
  Email__Username: "$SMTP_USER"
  Email__FromAddress: "$SMTP_USER"
  Email__Password: "${SMTP_PASSWORD// /}"
YAML
  mail_changed=yes
fi

# The nightly copy may add, read and replace files in one container, not delete them. Every run renews the key for a year.
ACCOUNT_KEY=$(az storage account keys list --resource-group "$RESOURCE_GROUP" --account-name "$ACCOUNT" --query '[0].value' --output tsv)
SAS=$(az storage container generate-sas --account-name "$ACCOUNT" --account-key "$ACCOUNT_KEY" --name backups \
  --permissions rcwl --expiry "$(( $(date -u +%Y) + 1 ))-$(date -u +%m)-01T00:00Z" --https-only --output tsv)
kubectl -n "$NAMESPACE" apply -f - <<YAML
apiVersion: v1
kind: Secret
metadata: { name: backup-target }
stringData:
  RCLONE_CONFIG_TARGET_TYPE: azureblob
  RCLONE_CONFIG_TARGET_SAS_URL: "https://$ACCOUNT.blob.core.windows.net/backups?$SAS"
  RCLONE_CONFIG_TARGET_NO_CHECK_CONTAINER: "true"
YAML

# The public entry gets the name <NAME>.<region>.cloudapp.azure.com.
helm upgrade --install traefik oci://ghcr.io/traefik/helm/traefik --version 43.3.1 --namespace traefik --create-namespace \
  -f service/deploy/azure/traefik-values.yaml \
  --set service.annotations."service\.beta\.kubernetes\.io/azure-dns-label-name"="$NAME" --wait

# cert-manager asks Let's Encrypt for the HTTPS certificate (HTTP-01 through the same entry).
helm upgrade --install cert-manager oci://quay.io/jetstack/charts/cert-manager --version v1.21.4 --namespace cert-manager \
  --create-namespace --set crds.enabled=true --wait
kubectl apply -f - <<YAML
apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: letsencrypt
spec:
  acme:
    server: https://acme-v02.api.letsencrypt.org/directory
    email: "$ACME_EMAIL"
    privateKeySecretRef: { name: letsencrypt-account }
    solvers:
      - http01:
          ingress:
            ingressClassName: traefik
YAML

kubectl -n "$NAMESPACE" create secret docker-registry ghcr --docker-server=ghcr.io \
  --docker-username="$GHCR_USER" --docker-password="$GHCR_TOKEN" --dry-run=client -o yaml | kubectl apply -f -

for chart in service/*/chart service/deploy/helm/sensepath; do
  helm dependency update "$chart" >/dev/null
done

helm upgrade --install sensepath service/deploy/helm/sensepath --namespace "$NAMESPACE" \
  -f service/deploy/helm/sensepath/values-azure.yaml \
  --set-string global.imageTag="$TAG" \
  --set ingress.host="$HOST" \
  --set-string identity.env.Auth__AdminEmails__0="$ADMIN_EMAIL" \
  --set identity.env.Site__Url="https://$HOST" \
  --set catalog.env.Storage__PublicUrl="https://$HOST" \
  --set billing.env.Payments__ResultUrl="https://$HOST/billing" \
  --set billing.env.Payments__CallbackUrl="https://$HOST/api/billing/payments/callback" \
  --wait --timeout 20m

# A running identity reads the mailbox only when it starts.
[[ -z $mail_changed ]] || kubectl -n "$NAMESPACE" rollout restart deployment/identity

echo
echo "SensePath:     https://$HOST  (the certificate can take a few minutes)"
echo "Backup now:    kubectl -n $NAMESPACE create job backup-now --from=cronjob/backup"
echo "Save money:    az aks stop -g $RESOURCE_GROUP -n $CLUSTER   (az aks start ... to continue)"
