#!/usr/bin/env bash
# End-to-end check of a running local cluster (M1 "done when"):
# register through the web origin -> letter in Mailpit -> confirm -> profile -> catalog -> traces in Tempo.
# Needs: curl, jq, kubectl.
set -euo pipefail

WEB=${WEB:-http://localhost:8080}
MAILPIT=${MAILPIT:-http://localhost:8025}
NAMESPACE=${NAMESPACE:-sensepath}
EMAIL="smoke-$(date +%s)-$RANDOM@example.com"
PASSWORD="Smoke-test1"

retry() { # retry <seconds> <command...>
  local deadline=$((SECONDS + $1)); shift
  until "$@"; do
    if (( SECONDS > deadline )); then echo "timed out: $*" >&2; return 1; fi
    sleep 3
  done
}

echo "0. All services are rolled out and ready"
kubectl -n "$NAMESPACE" rollout status deployment --timeout=5m

echo "1. Web app answers"
retry 120 curl -sf -o /dev/null "$WEB/"

echo "2. Register $EMAIL"
status=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$WEB/api/identity/auth/register" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"displayName\":\"Smoke\",\"preferredLanguage\":\"uk\"}")
[[ $status == 202 ]] || { echo "register returned $status" >&2; exit 1; }

echo "3. Login before confirmation is refused"
status=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$WEB/api/identity/auth/login" \
  -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}")
[[ $status == 403 ]] || { echo "login before confirmation returned $status" >&2; exit 1; }

echo "4. Confirmation letter arrives in Mailpit"
find_letter() { curl -sf "$MAILPIT/api/v1/search?query=to:$EMAIL" | jq -e '.messages[0].ID' > /tmp/letter-id; }
retry 60 find_letter
body=$(curl -sf "$MAILPIT/api/v1/message/$(jq -r . /tmp/letter-id)" | jq -r .Text)
user_id=$(grep -o 'userId=[0-9a-f-]*' <<<"$body" | head -1 | cut -d= -f2)
# The token is base64url, so it needs no URL decoding.
token=$(grep -o 'token=[A-Za-z0-9_-]*' <<<"$body" | head -1 | cut -d= -f2)
[[ -n $user_id && -n $token ]] || { echo "no link in letter: $body" >&2; exit 1; }

echo "5. Confirm email -> signed in"
access=$(curl -sf -X POST "$WEB/api/identity/auth/confirm-email" -H 'Content-Type: application/json' \
  -d "$(jq -n --arg u "$user_id" --arg t "$token" '{userId:$u, token:$t}')" | jq -r .accessToken)
[[ -n $access && $access != null ]] || { echo "confirm-email failed" >&2; exit 1; }

echo "6. Profile through the gateway"
me=$(curl -sf "$WEB/api/identity/users/me" -H "Authorization: Bearer $access")
[[ $(jq -r .email <<<"$me") == "$EMAIL" ]] || { echo "unexpected profile: $me" >&2; exit 1; }

echo "7. Create a class and a dataset in the catalog"
auth=(-H "Authorization: Bearer $access" -H 'Content-Type: application/json')
class_id=$(curl -sf -X POST "$WEB/api/catalog/classes" "${auth[@]}" -d '{"key":"keys","name":"Ключі"}' | jq -r .id)
dataset_id=$(curl -sf -X POST "$WEB/api/catalog/datasets" "${auth[@]}" \
  -d "$(jq -n --arg c "$class_id" '{name:"Дім", classIds:[$c]}')" | jq -r .id)
# Lower-case search must find "Дім"; the Cyrillic query has to be URL-encoded.
listed=$(curl -sfG "$WEB/api/catalog/datasets" --data-urlencode "search=дім" -H "Authorization: Bearer $access" | jq -r '.items[0].id')
[[ $listed == "$dataset_id" ]] || { echo "dataset not listed (created $dataset_id, listed $listed)" >&2; exit 1; }

echo "8. Upload a photo with a signed link through the web origin and read it back"
printf 'smoke-photo' > /tmp/smoke.png
upload=$(curl -sf -X POST "$WEB/api/catalog/datasets/$dataset_id/images" "${auth[@]}" -d '{"contentType":"image/png","fileName":"smoke.png"}')
image_id=$(jq -r .id <<<"$upload")
curl -sf -X PUT "$(jq -r .uploadUrl <<<"$upload")" -H 'Content-Type: image/png' --data-binary @/tmp/smoke.png -o /dev/null
curl -sf -X POST "$WEB/api/catalog/datasets/$dataset_id/images/$image_id/complete" -H "Authorization: Bearer $access" -o /dev/null
download=$(curl -sf "$WEB/api/catalog/datasets/$dataset_id/images" -H "Authorization: Bearer $access" | jq -r '.[0].downloadUrl')
[[ $(curl -sf "$download") == smoke-photo ]] || { echo "downloaded photo differs" >&2; exit 1; }

echo "9. Traces of gateway, identity and catalog reach Tempo"
kubectl -n "$NAMESPACE" port-forward svc/lgtm 3200:3200 >/dev/null 2>&1 &
pf=$!
trap 'kill $pf 2>/dev/null || true' EXIT
has_traces() {
  for svc in gateway identity catalog; do
    curl -sf "http://localhost:3200/api/search?tags=service.name%3D$svc&limit=1" | jq -e '.traces | length > 0' >/dev/null || return 1
  done
}
retry 90 has_traces

echo "Smoke test passed."
