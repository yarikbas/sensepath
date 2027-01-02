#!/usr/bin/env bash
# Creates (or updates) SensePath on Azure from Cloud Shell, the terminal inside the Azure portal: nothing to
# install and nobody to sign in. Finds a region and a server size that the subscription may use, asks for what
# only a person knows and runs up.sh. Paste in Cloud Shell (Bash), the first time and for every update:
#
#   rm -rf sensepath; git clone --depth 1 -b main https://github.com/yarikbas/sensepath && bash sensepath/service/deploy/azure/cloud.sh
#
# Cloud Shell forgets its files, so everything that an update needs is read back from Azure.
# LOCATION, NODE_SIZE and NAME can be set to choose by hand, each one alone too.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
UP=${UP:-$here/up.sh}
group=${RESOURCE_GROUP:-sensepath}
cluster=${CLUSTER:-sensepath}
field() { python3 -c 'import json, sys; print(json.load(sys.stdin)[sys.argv[1]])' "$1"; }

# The same public name in every session, without a file to keep.
NAME=${NAME:-sensepath-$(az account show --query id --output tsv | tr -d '\r\n' | sha256sum | cut -c1-6)}
export NAME

if site=$(az aks show --resource-group "$group" --name "$cluster" \
    --query "{location:location, size:agentPoolProfiles[0].vmSize, power:powerState.code}" --output json 2>/dev/null); then
  echo "Updating the site in Azure."
  LOCATION=$(field location <<<"$site")
  NODE_SIZE=$(field size <<<"$site")
  if [[ $(field power <<<"$site") == Stopped ]]; then
    echo "The server is stopped. Starting it, this takes a few minutes..."
    az aks start --resource-group "$group" --name "$cluster"
  fi
  az aks get-credentials --resource-group "$group" --name "$cluster" --overwrite-existing
  # Cloud Shell may close in the middle of an installation. Helm would then refuse the next one forever.
  kubectl -n sensepath delete secret -l 'owner=helm,name=sensepath,status in (pending-install,pending-upgrade,pending-rollback)'
  ACME_EMAIL=${ACME_EMAIL:-$(kubectl get clusterissuer letsencrypt --ignore-not-found -o jsonpath='{.spec.acme.email}' 2>/dev/null || true)}
  saved=$(kubectl -n sensepath get secret ghcr --ignore-not-found -o jsonpath='{.data.\.dockerconfigjson}' | base64 -d)
  if [[ -z ${GHCR_TOKEN:-} && -n $saved ]]; then
    GHCR_USER=$(python3 -c 'import json, sys; print(json.load(sys.stdin)["auths"]["ghcr.io"]["username"])' <<<"$saved")
    GHCR_TOKEN=$(python3 -c 'import json, sys; print(json.load(sys.stdin)["auths"]["ghcr.io"]["password"])' <<<"$saved")
  fi
elif [[ -z ${LOCATION:-} || -z ${NODE_SIZE:-} ]]; then
  # A new subscription has servers switched off and then shows no quota for them in any region.
  echo "Switching on servers in this subscription (a few minutes the first time)..."
  az provider register --namespace Microsoft.Compute --wait
  # A group left by a failed first run keeps its region.
  if ! regions=${LOCATION:-$(az group show --name "$group" --query location --output tsv 2>/dev/null)}; then
    regions=$(az policy assignment list --disable-scope-strict-match --output json | python3 -c '
import json, re, sys
found = []
for rule in json.load(sys.stdin):
    for parameter in (rule.get("parameters") or {}).values():
        value = parameter.get("value")
        if isinstance(value, list):
            found += [v for v in value if isinstance(v, str) and re.fullmatch("[a-z]+[0-9]?", v)]
near = ["polandcentral", "germanywestcentral", "austriaeast", "italynorth", "swedencentral", "westeurope"]
found = list(dict.fromkeys(found)) or near
print(*sorted(found, key=lambda r: near.index(r) if r in near else len(near)))')
  fi
  echo "Looking for a server in: $regions (a few minutes)..."
  choice=$(for region in $regions; do
    az vm list-usage --location "$region" --output json > "/tmp/usage.$$" || continue
    az vm list-skus --location "$region" --resource-type virtualMachines --output json > "/tmp/sizes.$$" || continue
    # 2 vCPU and 8 GB, not Arm, and within the quota of the subscription. Not B-series: AKS does not support it
    # for the pool that runs its own pods. The cheapest goes first.
    python3 - "$region" "/tmp/usage.$$" "/tmp/sizes.$$" "${NODE_SIZE:-}" <<'PY'
import json, sys
region, usage, sizes, chosen = sys.argv[1], json.load(open(sys.argv[2])), json.load(open(sys.argv[3])), sys.argv[4]
free = {u["name"]["value"].lower(): int(u["limit"]) - int(u["currentValue"]) for u in usage}
order = ["Standard_D2as_v5", "Standard_D2s_v5", "Standard_D2as_v4", "Standard_D2s_v3"]
for size in sizes:
    can = {c["name"]: c["value"] for c in size.get("capabilities") or []}
    wanted = {"vCPUs": "2", "MemoryGB": "8", "CpuArchitectureType": "x64", "PremiumIO": "True"}
    fits = size["name"] == chosen if chosen else not size["name"].startswith("Standard_B") and all(can.get(k) == v for k, v in wanted.items())
    if fits and min(free.get("cores", 0), free.get(size["family"].lower(), 0)) >= int(can.get("vCPUs", 2)):
        name = size["name"]
        print(order.index(name) if name in order else 4 if name.startswith("Standard_D2") else 5, region, name)
PY
  done | sort -s -n -k1,1 | sed -n 1p)
  rm -f "/tmp/usage.$$" "/tmp/sizes.$$"
  if [[ -z $choice ]]; then
    echo "This subscription may not create ${NODE_SIZE:-a server with 2 vCPU and 8 GB} in: $regions" >&2
    exit 1
  fi
  read -r _ LOCATION NODE_SIZE <<<"$choice"
fi
export LOCATION NODE_SIZE
echo "Region $LOCATION, server $NODE_SIZE"

[[ -n ${ACME_EMAIL:-} ]] || read -rp "Your email (it becomes the admin of the site): " ACME_EMAIL
[[ -n ${GHCR_TOKEN:-} ]] || { read -rsp "GitHub token (nothing is shown while you paste): " GHCR_TOKEN; echo; }
export ACME_EMAIL GHCR_TOKEN GHCR_USER=${GHCR_USER:-yarikbas}

cd "$here/../../.."
bash "$UP"
