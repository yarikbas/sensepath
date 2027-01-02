#!/usr/bin/env bash
# Starts the whole SensePath service on a local kind cluster without Tilt.
# Usage: service/deploy/up.sh            (from the repository root)
# Needs: docker, kind, kubectl, helm.
# Optional: SENSEPATH_HELM_ARGS, e.g. "--set catalog.env.CataloguePacks__Url=" to go without the photos from the internet.
set -euo pipefail
cd "$(dirname "$0")/../.."

CLUSTER=sensepath
NAMESPACE=sensepath

if ! kind get clusters | grep -qx "$CLUSTER"; then
  kind create cluster --config service/deploy/kind/cluster.yaml
fi

# identity, catalog, training, devices, billing, support, media, ml-worker and packager are built from service/ because they also need building-blocks and contracts.
docker build -t sensepath-identity:dev -f service/identity/Dockerfile service
docker build -t sensepath-catalog:dev -f service/catalog/Dockerfile service
docker build -t sensepath-training:dev -f service/training/Dockerfile service
docker build -t sensepath-devices:dev -f service/devices/Dockerfile service
docker build -t sensepath-billing:dev -f service/billing/Dockerfile service
docker build -t sensepath-support:dev -f service/support/Dockerfile service
docker build -t sensepath-media:dev -f service/media/Dockerfile service
docker build -t sensepath-ml-worker:dev -f service/ml-worker/Dockerfile service
docker build -t sensepath-packager:dev -f service/packager/Dockerfile service
docker build -t sensepath-speech:dev service/speech
docker build -t sensepath-gateway:dev service/gateway
docker build -t sensepath-web:dev service/web
for svc in identity catalog training devices billing support media ml-worker packager speech gateway web; do
  kind load docker-image "sensepath-$svc:dev" --name "$CLUSTER"
done

for chart in service/identity/chart service/catalog/chart service/training/chart service/devices/chart service/billing/chart service/support/chart service/media/chart service/ml-worker/chart service/packager/chart service/speech/chart service/gateway/chart service/web/chart service/deploy/helm/sensepath; do
  helm dependency update "$chart" >/dev/null
done

installed=$(helm status sensepath -n "$NAMESPACE" >/dev/null 2>&1 && echo yes || echo no)

helm upgrade --install sensepath service/deploy/helm/sensepath \
  --namespace "$NAMESPACE" --create-namespace --wait --timeout 10m ${SENSEPATH_HELM_ARGS:-}

if [[ $installed == yes ]]; then
  # Pods keep the same image tag (dev); restart them so freshly built images are picked up.
  kubectl -n "$NAMESPACE" rollout restart deployment identity catalog training devices billing support media ml-worker packager speech gateway web
  kubectl -n "$NAMESPACE" rollout status deployment identity catalog training devices billing support media ml-worker packager speech gateway web --timeout 5m
fi

echo
echo "SensePath:  http://localhost:8080"
echo "Mailpit:    http://localhost:8025"
echo "Grafana:    http://localhost:3000"
