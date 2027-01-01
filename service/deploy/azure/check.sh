#!/usr/bin/env bash
# Checks the cloud settings without a cloud: renders the chart as up.sh does and looks at the result.
# Run from the repository root. Needs: helm (and a network for the Traefik chart).
set -euo pipefail

CHART=service/deploy/helm/sensepath
for chart in service/*/chart "$CHART"; do helm dependency update "$chart" >/dev/null; done

render() { helm template sensepath "$CHART" -f "$CHART/values-azure.yaml" --set-string global.imageTag=0123abc --set ingress.host=example.test "$@"; }
fail() { echo "FAILED: $1" >&2; exit 1; }
refuses() { # refuses <what> <helm arguments...>
  local what=$1 output; shift
  if output=$(render "$@" 2>&1); then fail "the chart accepts $what on a public site"; fi
  [[ $output == *"Public site:"* ]] || fail "$what: another error: $output"
  echo "ok: refuses $what"
}

site=$(render)

! grep -nE 'type: (NodePort|LoadBalancer)|nodePort:' <<<"$site" || fail "something besides the site is public"
echo "ok: only the site is public"

images=$(grep -oE 'image: "?[^" ]*sensepath-[^" ]+' <<<"$site" | sort -u)
[[ $(wc -l <<<"$images") == 11 ]] || fail "expected 11 services, got: $images"
! grep -v ':0123abc$' <<<"$images" || fail "a service has its own version"
echo "ok: all services have one version"

storage=$(render -s templates/seaweedfs.yaml)
soft=$(grep -A1 'name: GOMEMLIMIT' <<<"$storage" | grep -oE '[0-9]+MiB' | tr -dc 0-9 || true)
hard=$(grep -oE 'limits: \{ memory: [0-9]+Mi' <<<"$storage" | tr -dc 0-9)
[[ -n $soft ]] && (( soft < hard )) || fail "storage does not free memory before its limit, so it can be killed while it works"
echo "ok: storage frees memory at $soft MiB, before the limit of $hard MiB"

refuses "the test mailbox" --set mailpit.enabled=true
refuses "letters without encryption" --set identity.env.Email__Security=None
refuses "the pretend trainer" --set ml-worker.enabled=true
refuses "a floating version" --set-string global.imageTag=
refuses "no backups" --set backup.enabled=false

# AKS does not support B-series for the pool that runs its own pods, and students may use only some sizes.
! grep -qE "nodeSize string = 'Standard_B|NODE_SIZE:-Standard_B|else \{ 'Standard_B" service/deploy/azure/{main.bicep,up.sh,up.ps1} || fail "the default server size is not supported by AKS"
for script in up.sh up.ps1; do
  grep -qE 'parameters.*nodeSize=' "service/deploy/azure/$script" || fail "$script cannot choose the size of the server"
  grep -qE "provider'?,? '?register" "service/deploy/azure/$script" || fail "$script does not switch on the services of a new subscription"
done
echo "ok: the size of the server can be chosen"

# up.sh and up.ps1 must install the same versions of the same charts.
versions() { grep -oE "(traefik|cert-manager)'?,? '?--version'?,? '?v?[0-9.]+" "$1" | tr -d "',"; }
[[ $(versions service/deploy/azure/up.sh) == "$(versions service/deploy/azure/up.ps1)" ]] || fail "up.sh and up.ps1 differ"
traefik=$(versions service/deploy/azure/up.sh | awk '/^traefik/ { print $3 }')
entry=$(helm template traefik oci://ghcr.io/traefik/helm/traefik --version "$traefik" -f service/deploy/azure/traefik-values.yaml \
  --set service.annotations."service\.beta\.kubernetes\.io/azure-dns-label-name"=example)
grep -q 'externalTrafficPolicy: Local' <<<"$entry" || fail "Traefik hides the addresses of visitors"
grep -q 'azure-dns-label-name: example' <<<"$entry" || fail "Traefik has no public name"
echo "ok: Traefik $traefik keeps the addresses of visitors"
certs=$(versions service/deploy/azure/up.sh | awk '/^cert-manager/ { print $3 }')
helm show chart oci://quay.io/jetstack/charts/cert-manager --version "$certs" >/dev/null || fail "no cert-manager $certs"
echo "ok: cert-manager $certs exists"
