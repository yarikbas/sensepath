#!/usr/bin/env bash
# Checks the questions and choices of cloud.sh with stand-ins for az, kubectl, helm and up.sh. Needs: jq.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
box=$(mktemp -d); trap 'rm -rf "$box"' EXIT
mkdir "$box/bin"

cat > "$box/bin/az" <<'STUB'
#!/usr/bin/env bash
sku() { printf '{"name":"%s","family":"%s","capabilities":[{"name":"vCPUs","value":"2"},{"name":"MemoryGB","value":"8"},{"name":"CpuArchitectureType","value":"%s"},{"name":"PremiumIO","value":"True"}]}' "$1" "$2" "$3"; }
case "$*" in
  "account show"*) echo "00000000-0000-0000-0000-000000000001" ;;
  "policy assignment list"*) echo '[{"parameters":null},{"parameters":{"effect":{"value":"Deny"}}},{"parameters":{"listOfAllowedLocations":{"value":["italynorth","polandcentral","austriaeast"]}}}]' ;;
  # A new subscription shows no quota before the service is switched on.
  "vm list-usage"*) grep -q "^az provider register .*Microsoft.Compute.*--wait" "$LOG" || { echo '[]'; exit 0; }
      echo '[{"name":{"value":"cores"},"limit":"6","currentValue":"0"},{"name":{"value":"bsv2"},"limit":"4","currentValue":"0"},{"name":{"value":"dsv6"},"limit":"4","currentValue":"0"},{"name":{"value":"full"},"limit":"0","currentValue":"0"}]' ;;
  "vm list-skus"*) case "$*" in
      *italynorth*) echo "[$(sku Standard_B2pls_v2 bsv2 Arm64),$(sku Standard_B2s_v2 full x64),$(sku Standard_D2s_v6 dsv6 x64)]" ;;
      *) case "${SIZES:-all}" in none) echo '[]' ;; burst) echo "[$(sku Standard_B2s_v2 bsv2 x64)]" ;; *) echo "[$(sku Standard_B2s_v2 bsv2 x64),$(sku Standard_D2s_v6 dsv6 x64),$(sku Standard_D2as_v5 dsv6 x64)]" ;; esac ;;
    esac ;;
  "group show"*) [[ -n ${GROUP:-} ]] && echo "$GROUP" || exit 3 ;;
  "aks show"*) [[ -n ${CLUSTER_JSON:-} ]] && echo "$CLUSTER_JSON" || exit 3 ;;
  *) echo "az $*" >> "$LOG" ;;
esac
STUB
cat > "$box/bin/kubectl" <<'STUB'
#!/usr/bin/env bash
case "$*" in
  *"get secret ghcr"*) [[ -n ${OLD_SITE:-} ]] && printf '{"auths":{"ghcr.io":{"username":"saved","password":"saved-token"}}}' | base64 -w0 ;;
  *"get clusterissuer"*) [[ -n ${OLD_SITE:-} ]] && printf 'saved@example.test' ;;
  *) echo "kubectl $*" >> "$LOG" ;;
esac
exit 0
STUB
printf '#!/usr/bin/env bash\necho "up $LOCATION $NODE_SIZE $NAME $ACME_EMAIL $GHCR_USER $GHCR_TOKEN" >> "$LOG"\n' > "$box/up.sh"
chmod +x "$box/bin/"* "$box/up.sh"
export PATH="$box/bin:$PATH" UP="$box/up.sh" LOG="$box/log"

fail() { echo "FAILED: $1" >&2; cat "$LOG" >&2; exit 1; }
run() { : > "$LOG"; bash "$here/cloud.sh" > "$box/out" 2>&1; }
logged() { grep -qE -- "$1" "$LOG" || fail "$2"; }

printf 'me@example.test\ntoken\n' | run || fail "the first run stops: $(cat "$box/out")"
logged '^up polandcentral Standard_D2as_v5 sensepath-[0-9a-f]{6} me@example.test yarikbas token$' "the first run does not take the cheapest supported size in an allowed region"
name=$(awk '/^up/ { print $4 }' "$LOG")
! grep -q token "$box/out" || [[ $(grep -c 'token' "$box/out") == "$(grep -ci 'github token' "$box/out")" ]] || fail "the token is shown"
echo "ok: a new site gets an allowed region and size"

if printf 'me@example.test\ntoken\n' | SIZES=burst GROUP=polandcentral run; then fail "takes a B-series server, which AKS does not support"; fi
echo "ok: never takes a B-series server"

printf 'me@example.test\ntoken\n' | NODE_SIZE=Standard_D2s_v6 run || fail "a size chosen by hand stops the run: $(cat "$box/out")"
logged '^up polandcentral Standard_D2s_v6 ' "a size chosen by hand is replaced"
if printf 'me@example.test\ntoken\n' | NODE_SIZE=Standard_D2s_v9 run; then fail "a size that no region has is accepted"; fi
grep -q 'Standard_D2s_v9' "$box/out" || fail "the message does not name the size"
echo "ok: keeps a size chosen by hand"

if printf 'me@example.test\ntoken\n' | SIZES=none GROUP=austriaeast run; then fail "a region without sizes is accepted"; fi
grep -q 'austriaeast' "$box/out" || fail "the message does not name the region"
echo "ok: says when nothing fits"

OLD_SITE=1 GROUP=polandcentral CLUSTER_JSON='{"location":"polandcentral","size":"Standard_D2s_v6","power":"Stopped"}' run < /dev/null || fail "an update stops: $(cat "$box/out")"
logged '^az aks start' "a stopped server is not started"
logged "^up polandcentral Standard_D2s_v6 $name saved@example.test saved saved-token\$" "an update does not keep the settings of the site"
logged 'delete secret -l owner=helm,name=sensepath,status in \(pending' "an interrupted installation blocks the next one"
echo "ok: an update asks nothing and keeps the site"
