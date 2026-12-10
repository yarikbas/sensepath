#!/usr/bin/env bash
# Creates (or updates) SensePath on AKS and prints its address. Run from the repository root after
# `az login`. Needs: az (with bicep), kubectl, helm.
#
#   GHCR_USER=<github login> GHCR_TOKEN=<token with read:packages> ACME_EMAIL=<your email> \
#     service/deploy/azure/up.sh
#
# Optional: RESOURCE_GROUP (sensepath), LOCATION (westeurope), CLUSTER (sensepath),
# NAME (public name prefix, sensepath-<random>), TAG (image tag, latest),
# ADMIN_EMAIL (registers as the first admin, defaults to ACME_EMAIL).
set -euo pipefail

: "${GHCR_USER:?GitHub login that can read the sensepath packages}"
: "${GHCR_TOKEN:?GitHub token with read:packages}"
: "${ACME_EMAIL:?email for certificate expiry notices}"
RESOURCE_GROUP=${RESOURCE_GROUP:-sensepath}
LOCATION=${LOCATION:-westeurope}
CLUSTER=${CLUSTER:-sensepath}
TAG=${TAG:-latest}
ADMIN_EMAIL=${ADMIN_EMAIL:-$ACME_EMAIL}
NAMESPACE=sensepath
STATE=service/deploy/azure/.name
if [[ -z ${NAME:-} ]]; then
  # Public names must be unique in the region; keep the first random one for later runs.
  [[ -f $STATE ]] || echo "sensepath-$(openssl rand -hex 3)" > "$STATE"
  NAME=$(cat "$STATE")
fi
HOST="$NAME.$LOCATION.cloudapp.azure.com"
LABELS="http://$NAME-labels.$LOCATION.cloudapp.azure.com:8080"

az group create --name "$RESOURCE_GROUP" --location "$LOCATION" --output none
az deployment group create --resource-group "$RESOURCE_GROUP" \
  --template-file service/deploy/azure/main.bicep --parameters clusterName="$CLUSTER" --output none
az aks get-credentials --resource-group "$RESOURCE_GROUP" --name "$CLUSTER" --overwrite-existing

# The managed NGINX gets a public name: <NAME>.<region>.cloudapp.azure.com.
kubectl apply -f - <<YAML
apiVersion: approuting.kubernetes.azure.com/v1alpha1
kind: NginxIngressController
metadata:
  name: default
spec:
  ingressClassName: webapprouting.kubernetes.azure.com
  controllerNamePrefix: nginx
  loadBalancerAnnotations:
    service.beta.kubernetes.io/azure-dns-label-name: "$NAME"
YAML

# cert-manager asks Let's Encrypt for the HTTPS certificate (HTTP-01 through the same ingress).
helm repo add jetstack https://charts.jetstack.io --force-update >/dev/null
helm upgrade --install cert-manager jetstack/cert-manager --namespace cert-manager --create-namespace \
  --version v1.17.2 --set crds.enabled=true --wait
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
            ingressClassName: webapprouting.kubernetes.azure.com
YAML

kubectl create namespace "$NAMESPACE" --dry-run=client -o yaml | kubectl apply -f -
kubectl -n "$NAMESPACE" create secret docker-registry ghcr --docker-server=ghcr.io \
  --docker-username="$GHCR_USER" --docker-password="$GHCR_TOKEN" --dry-run=client -o yaml | kubectl apply -f -

for chart in service/*/chart service/deploy/helm/sensepath; do
  helm dependency update "$chart" >/dev/null
done

tags=()
for svc in identity catalog training media devices billing support ml-worker packager gateway web; do
  tags+=(--set-string "$svc.image.tag=$TAG")
done

helm upgrade --install sensepath service/deploy/helm/sensepath --namespace "$NAMESPACE" \
  -f service/deploy/helm/sensepath/values-azure.yaml "${tags[@]}" \
  --set ingress.className=webapprouting.kubernetes.azure.com \
  --set ingress.host="$HOST" \
  --set labelStudio.publicUrl="$LABELS" \
  --set labelStudio.serviceAnnotations."service\.beta\.kubernetes\.io/azure-dns-label-name"="$NAME-labels" \
  --set identity.env.Auth__ConfirmEmailUrl="https://$HOST/confirm-email" \
  --set-string identity.env.Auth__AdminEmails__0="$ADMIN_EMAIL" \
  --set catalog.env.Storage__PublicUrl="https://$HOST" \
  --set catalog.env.LabelStudio__PublicUrl="$LABELS" \
  --set billing.env.Payments__ResultUrl="https://$HOST/billing" \
  --set billing.env.Payments__CallbackUrl="https://$HOST/api/billing/payments/callback" \
  --wait --timeout 20m

echo
echo "SensePath:     https://$HOST  (the certificate can take a few minutes)"
echo "Label Studio:  $LABELS"
echo "Letters:       kubectl -n $NAMESPACE port-forward svc/mailpit 8025   -> http://localhost:8025"
echo "Grafana:       kubectl -n $NAMESPACE port-forward svc/lgtm 3000      -> http://localhost:3000"
echo "Save money:    az aks stop -g $RESOURCE_GROUP -n $CLUSTER   (az aks start ... to continue)"
