#!/usr/bin/env bash
# End-to-end check of a running local cluster (M1 "done when"):
# register through the web origin -> words from the letter in Mailpit -> set password -> profile -> catalog -> photo cleaned by media
# -> dataset sent to an annotator -> training, ml-worker and packager up
# -> a copy of the ready-made dataset trained on "this computer" -> a package installed by the real agent -> the real runtime
#    names the user's own keys on a photo -> traces in Tempo
# -> everything comes back from a backup -> a deleted account leaves nothing behind.
# Needs: curl, jq, kubectl, helm, uv.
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

headers=$(curl -sfI "$WEB/")
for header in content-security-policy strict-transport-security x-content-type-options referrer-policy; do
  grep -qi "^$header:" <<<"$headers" || { echo "the web app does not send $header" >&2; exit 1; }
done

echo "2. Register $EMAIL"
post() { curl -sf -X POST "$WEB/api/identity$1" -H 'Content-Type: application/json' -d "$2" "${@:3}"; }
code_id=$(post /auth/register "{\"email\":\"$EMAIL\",\"displayName\":\"Smoke\",\"password\":\"$PASSWORD\",\"preferredLanguage\":\"uk\"}" | jq -r .codeId)
[[ -n $code_id && $code_id != null ]] || { echo "registration failed" >&2; exit 1; }

echo "3. Wrong password is refused"
status=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$WEB/api/identity/auth/login" \
  -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"Wrong-$PASSWORD\"}")
[[ $status == 401 ]] || { echo "wrong password returned $status" >&2; exit 1; }

echo "4. Letter with three words and no link arrives in Mailpit"
letters() { curl -sf "$MAILPIT/api/v1/search?query=to:${1:-$EMAIL}"; }
letters_are() { [[ $(letters | jq '.messages | length') == "$1" ]]; }
# The newest letter comes first; the words are in its subject after the colon.
words() { letters | jq -r '.messages[0].Subject' | sed 's/.*: *//'; }
retry 60 letters_are 1
code=$(words)
[[ $(wc -w <<<"$code") == 3 ]] || { echo "no three words in the letter: $code" >&2; exit 1; }
! curl -sf "$MAILPIT/api/v1/message/$(letters | jq -r '.messages[0].ID')" | jq -r '.Text, .HTML' | grep -q 'https\?://' \
  || { echo "the letter has a link" >&2; exit 1; }

echo "5. Confirm registration with the words"
tokens=$(post /auth/code/confirm "$(jq -n --arg i "$code_id" --arg c "$code" '{codeId:$i, code:$c}')")
access=$(jq -r .accessToken <<<"$tokens")
[[ -n $access && $access != null ]] || { echo "code confirmation failed" >&2; exit 1; }
# The first switch to the helper mode adds the role; it is in the next access token.
curl -sf -X PUT "$WEB/api/identity/users/me/roles" -H "Authorization: Bearer $access" -H 'Content-Type: application/json' \
  -d '{"roles":["user","helper"]}' || { echo "the helper role was refused" >&2; exit 1; }
access=$(curl -sf -X POST "$WEB/api/identity/auth/refresh" -H 'Content-Type: application/json' \
  -d "$(jq '{refreshToken}' <<<"$tokens")" | jq -r .accessToken)
[[ -n $access && $access != null ]] || { echo "refresh failed" >&2; exit 1; }

echo "6. Profile through the gateway"
me=$(curl -sf "$WEB/api/identity/users/me" -H "Authorization: Bearer $access")
[[ $(jq -r .email <<<"$me") == "$EMAIL" ]] || { echo "unexpected profile: $me" >&2; exit 1; }
user_id=$(jq -r .id <<<"$me")

echo "7. Create a class and a dataset in the catalog"
auth=(-H "Authorization: Bearer $access" -H 'Content-Type: application/json')
# "keys" is in the starter library already, so the smoke test makes its own class.
class_id=$(curl -sf -X POST "$WEB/api/catalog/classes" "${auth[@]}" -d '{"key":"smoke-object","name":"Тестовий предмет"}' | jq -r .id)
dataset_id=$(curl -sf -X POST "$WEB/api/catalog/datasets" "${auth[@]}" \
  -d "$(jq -n --arg c "$class_id" '{name:"Дім", classIds:[$c]}')" | jq -r .id)
# Lower-case search must find "Дім"; the Cyrillic query has to be URL-encoded.
listed=$(curl -sfG "$WEB/api/catalog/datasets" --data-urlencode "search=дім" -H "Authorization: Bearer $access" | jq -r '.items[0].id')
[[ $listed == "$dataset_id" ]] || { echo "dataset not listed (created $dataset_id, listed $listed)" >&2; exit 1; }

echo "8. Upload a photo with a signed link through the web origin; media cleans it"
# 80x40 JPEG with EXIF "rotate 90°", camera "TestCam" and a GPS position (service/media/tests/fixtures/gps-rotated.jpg).
base64 -d > /tmp/smoke.jpg <<<'/9j/4AAQSkZJRgABAQAAAQABAAD/4QCoRXhpZgAATU0AKgAAAAgAAwEPAAIAAAAIAAAAMgESAAMAAAABAAYAAIglAAQAAAABAAAAOgAAAABUZXN0Q2FtAAAEAAEAAgAAAAJOAAAAAAIABQAAAAMAAABwAAMAAgAAAAJFAAAAAAQABQAAAAMAAACIAAAAAAAAADEAAAABAAAAMgAAAAEAAAAeAAAAAQAAABgAAAABAAAAAQAAAAEAAAAtAAAAAf/bAEMAAgEBAQEBAgEBAQICAgICBAMCAgICBQQEAwQGBQYGBgUGBgYHCQgGBwkHBgYICwgJCgoKCgoGCAsMCwoMCQoKCv/bAEMBAgICAgICBQMDBQoHBgcKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCv/AABEIACgAUAMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgv/xAC1EAACAQMDAgQDBQUEBAAAAX0BAgMABBEFEiExQQYTUWEHInEUMoGRoQgjQrHBFVLR8CQzYnKCCQoWFxgZGiUmJygpKjQ1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4eLj5OXm5+jp6vHy8/T19vf4+fr/xAAfAQADAQEBAQEBAQEBAAAAAAAAAQIDBAUGBwgJCgv/xAC1EQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/APi+iiiv5TP9/AooooAK+Q6+vK+Q6/1U/Zl/81X/ANyP/u4f5r/tDP8Ammf+53/3UCiiiv8AVQ/zXCiiigD68ooor/lXP+lAKKKKACvkOvryvkOv9VP2Zf8AzVf/AHI/+7h/mv8AtDP+aZ/7nf8A3UCiiiv9VD/NcKKKKAPryiiiv+Vc/wClAKKKKACvkOiiv9VP2Zf/ADVf/cj/AO7h/mv+0M/5pn/ud/8AdQKKKK/1UP8ANcKKKKAP/9k='
start_upload() { curl -s -X POST "$WEB/api/catalog/datasets/$dataset_id/images" "${auth[@]}" \
  -d "$(jq -n --arg c "$class_id" '{contentType:"image/jpeg", fileName:"smoke.jpg", classId:$c}')"; }
[[ $(start_upload | jq -r .code) == ConsentRequired ]] || { echo "a photo was accepted without consent" >&2; exit 1; }
curl -sf -X POST "$WEB/api/catalog/photo-consent" -H "Authorization: Bearer $access" -o /dev/null
upload=$(start_upload)
image_id=$(jq -r .id <<<"$upload")
curl -sf -X PUT "$(jq -r .uploadUrl <<<"$upload")" -H 'Content-Type: image/jpeg' --data-binary @/tmp/smoke.jpg -o /dev/null
curl -sf -X POST "$WEB/api/catalog/datasets/$dataset_id/images/$image_id/complete" -H "Authorization: Bearer $access" -o /dev/null
photo() { curl -sf "$WEB/api/catalog/datasets/$dataset_id/images" -H "Authorization: Bearer $access" | jq -c '.[0]'; }
processed() { [[ $(photo | jq -r .status) == Processed ]]; }
retry 120 processed
p=$(photo)
[[ $(jq -r '"\(.width)x\(.height)"' <<<"$p") == 40x80 ]] || { echo "photo was not turned upright: $p" >&2; exit 1; }
curl -sf "$(jq -r .downloadUrl <<<"$p")" -o /tmp/clean.jpg
! grep -q TestCam /tmp/clean.jpg || { echo "metadata survived cleaning" >&2; exit 1; }
[[ $(curl -sf "$(jq -r .thumbnailUrl <<<"$p")" | head -c 2 | od -An -tx1 | tr -d ' ') == ffd8 ]] || { echo "no JPEG preview" >&2; exit 1; }

echo "9. The dataset goes to an annotator, and only an annotator sees the queue"
sent=$(curl -s -X POST "$WEB/api/catalog/datasets/$dataset_id/send" -H "Authorization: Bearer $access")
[[ $(jq -r .status <<<"$sent") == Labeling ]] \
  || { echo "the dataset did not go to an annotator: $sent" >&2; exit 1; }
[[ $(curl -s -o /dev/null -w '%{http_code}' "$WEB/api/catalog/labeling" -H "Authorization: Bearer $access") == 403 ]] \
  || { echo "a helper could open the annotators' queue" >&2; exit 1; }

echo "9a. Storage gives photos only to its own key"
kubectl -n "$NAMESPACE" port-forward svc/seaweedfs 18333:8333 >/dev/null 2>&1 &
pids=($!)
trap 'kill "${pids[@]}" 2>/dev/null || true' EXIT
secret() { kubectl -n "$NAMESPACE" get secret "$1" -o jsonpath="{.data.$2}" | base64 -d; }
storage() { # storage <user:key> <path> [curl arguments...] -> HTTP status
  curl -s -o /dev/null -w '%{http_code}' --aws-sigv4 aws:amz:us-east-1:s3 --user "$1" "http://localhost:18333$2" "${@:3}"
}
main_key="$(secret storage-credentials Storage__AccessKey):$(secret storage-credentials Storage__SecretKey)"
photo_path=$(jq -r .downloadUrl <<<"$p" | sed -E 's#^https?://[^/]+##; s#[?].*##')
reads_photo() { [[ $(storage "$main_key" "$photo_path") == 200 ]]; }
retry 30 reads_photo
[[ $(curl -s -o /dev/null -w '%{http_code}' "http://localhost:18333$photo_path") == 403 && $(storage "sensepath:wrong" "$photo_path") == 403 ]] \
  || { echo "storage shows a photo without its key" >&2; exit 1; }

echo "10. training answers through the gateway (nothing trained yet, so no models)"
[[ $(curl -sf "$WEB/api/training/models" -H "Authorization: Bearer $access") == "[]" ]] || { echo "training is not reachable" >&2; exit 1; }

echo "10a. devices: default settings, pair a wearable in the same network, the wearable asks for a package"
[[ $(curl -sf "$WEB/api/devices/config" -H "Authorization: Bearer $access" | jq -r .settings.language) == uk ]] || { echo "devices is not reachable" >&2; exit 1; }
device_token=$(curl -sf -X POST "$WEB/api/devices/device/visible" -H 'Content-Type: application/json' -d '{"name":"smoke-wearable"}' | jq -r .token)
visible_id=$(curl -sf "$WEB/api/devices/visible-devices" -H "Authorization: Bearer $access" | jq -r '.[] | select(.name == "smoke-wearable") | .id')
[[ -n $visible_id ]] || { echo "the website does not see the wearable next to it" >&2; exit 1; }
curl -sf -X POST "$WEB/api/devices/visible-devices/$visible_id/pair" -H "Authorization: Bearer $access" -o /dev/null
[[ $(curl -s -o /dev/null -w '%{http_code}' "$WEB/api/devices/device/package" -H "Authorization: Device $device_token") == 204 ]] \
  || { echo "paired device was not accepted" >&2; exit 1; }

echo "10b. ml-worker is connected and waiting for training jobs"
retry 60 bash -c "kubectl -n \"$NAMESPACE\" logs deploy/ml-worker | grep -q 'waiting for jobs'"

echo "10c. packager has its signing key and waits for package requests"
retry 60 bash -c "kubectl -n \"$NAMESPACE\" logs deploy/packager | grep -q 'waiting for package requests'"

echo "10d. the paired wearable gets the packager's public key from devices"
has_signing_key() {
  curl -sf "$WEB/api/devices/device/signing-keys" -H "Authorization: Device $device_token" \
    | jq -e 'length > 0 and (.[0].pem | startswith("-----BEGIN PUBLIC KEY-----"))' >/dev/null
}
retry 60 has_signing_key

echo "10e. A personal item with 3 photos becomes ready and devices learns about it"
item_id=$(curl -sf -X POST "$WEB/api/catalog/datasets" "${auth[@]}" \
  -d "$(jq -n --arg c "$class_id" '{name:"Мій предмет", classIds:[$c], kind:"personal"}')" | jq -r .id)
repo=$(cd "$(dirname "$0")/../.." && pwd)
# Three different pictures: one sent three times counts once.
keys_photos=("$repo"/service/catalog/starter/photos/{oi-055d6d9576c7fcf4,oi-0e3893511f460611,oi-163941f23842464c}.jpg)
for photo in "${keys_photos[@]}"; do
  upload=$(curl -sf -X POST "$WEB/api/catalog/datasets/$item_id/images" "${auth[@]}" -d '{"contentType":"image/jpeg","fileName":"item.jpg"}')
  curl -sf -X PUT "$(jq -r .uploadUrl <<<"$upload")" -H 'Content-Type: image/jpeg' --data-binary @"$photo" -o /dev/null
  curl -sf -X POST "$WEB/api/catalog/datasets/$item_id/images/$(jq -r .id <<<"$upload")/complete" -H "Authorization: Bearer $access" -o /dev/null
done
item_photos_processed() {
  curl -sf "$WEB/api/catalog/datasets/$item_id/images" -H "Authorization: Bearer $access" | jq -e 'map(select(.status == "Processed")) | length == 3' >/dev/null
}
retry 120 item_photos_processed
curl -sf -X POST "$WEB/api/catalog/datasets/$item_id/personal/ready" -H "Authorization: Bearer $access" | jq -e '.status == "Ready"' >/dev/null \
  || { echo "personal item did not become ready" >&2; exit 1; }
devices_knows_item() {
  curl -sf "$WEB/api/devices/personal-items" -H "Authorization: Bearer $access" | jq -e --arg id "$item_id" 'any(.[]; .id == $id and .photos == 3)' >/dev/null
}
retry 60 devices_knows_item

echo "10f. billing: a new user is on trial; a test payment for a month extends the subscription"
on_trial() { [[ $(curl -sf "$WEB/api/billing/account" -H "Authorization: Bearer $access" | jq -r .status) == trial ]]; }
retry 30 on_trial
order=$(curl -sf -X POST "$WEB/api/billing/subscription" "${auth[@]}" -d '{"months":1,"useCredits":false}' | jq -r .checkout.fields.order_id)
pay() { curl -s -o /dev/null -w '%{http_code}' -X POST "$WEB/api/billing/payments/callback" "$@" --data-urlencode "order_id=$order" --data-urlencode status=success; }
[[ $(pay) == 401 ]] || { echo "a stranger could confirm a test payment" >&2; exit 1; }
[[ $(pay -H "Authorization: Bearer $access") == 200 ]] || { echo "the payer could not confirm a test payment" >&2; exit 1; }
[[ $(curl -sf "$WEB/api/billing/account" -H "Authorization: Bearer $access" | jq -r '.paidUntil != null') == true ]] \
  || { echo "test payment did not extend the subscription" >&2; exit 1; }
# devices asks billing over gRPC before saving settings; it lets the change through if billing is unreachable, so check its log.
curl -sf -X PUT "$WEB/api/devices/config" "${auth[@]}" \
  -d "$(curl -sf "$WEB/api/devices/config" -H "Authorization: Bearer $access" | jq -c '.settings | .volume = 70')" -o /dev/null
! kubectl -n "$NAMESPACE" logs deploy/devices | grep -q 'billing is unreachable' || { echo "devices cannot reach billing over gRPC" >&2; exit 1; }

echo "10g. support: a user opens a ticket and sees it in their list"
ticket_id=$(curl -sf -X POST "$WEB/api/support/tickets" "${auth[@]}" -d '{"subject":"Smoke test","text":"Is anybody there?"}' | jq -r .id)
curl -sf "$WEB/api/support/tickets" -H "Authorization: Bearer $access" | jq -e --arg id "$ticket_id" 'any(.[]; .id == $id and .status == "open")' >/dev/null \
  || { echo "the new ticket is not in the user's list" >&2; exit 1; }
curl -sf "$WEB/api/support/questions?language=uk" -H "Authorization: Bearer $access" | jq -e 'length > 0' >/dev/null \
  || { echo "there are no frequent questions" >&2; exit 1; }
[[ $(curl -s -o /dev/null -w '%{http_code}' "$WEB/api/support/staff/tickets" -H "Authorization: Bearer $access") == 403 ]] \
  || { echo "a regular user could read the tickets of others" >&2; exit 1; }

echo "10g1. the team answers the ticket, and the answer comes by mail with the way back to it"
staff_email="team-$(date +%s)-$RANDOM@example.com"
staff_code_id=$(post /auth/register "{\"email\":\"$staff_email\",\"displayName\":\"Team\",\"password\":\"$PASSWORD\",\"preferredLanguage\":\"uk\"}" | jq -r .codeId)
staff_has_words() { [[ $(letters "$staff_email" | jq '.messages | length') == 1 ]]; }
retry 60 staff_has_words
# Only an admin gives these roles, and a new site has no admin yet.
kubectl -n "$NAMESPACE" exec postgres-0 -- psql -U postgres -d identity -qc "INSERT INTO identity.\"AspNetUserRoles\" (\"UserId\", \"RoleId\")
  SELECT u.\"Id\", r.\"Id\" FROM identity.\"AspNetUsers\" u, identity.\"AspNetRoles\" r WHERE u.\"Email\" = '$staff_email' AND r.\"Name\" IN ('support', 'admin')"
staff_access=$(post /auth/code/confirm "$(jq -n --arg i "$staff_code_id" --arg c "$(letters "$staff_email" | jq -r '.messages[0].Subject' | sed 's/.*: *//')" '{codeId:$i, code:$c}')" | jq -r .accessToken)
curl -sf -o /dev/null -X POST "$WEB/api/support/tickets/$ticket_id/messages" -H "Authorization: Bearer $staff_access" -H 'Content-Type: application/json' \
  -d '{"text":"Somebody is here."}' || { echo "the team could not answer" >&2; exit 1; }
answer_is_in_the_mail() {
  local id; id=$(letters | jq -r '.messages[0].ID')
  curl -sf "$MAILPIT/api/v1/message/$id" | jq -r .Text | grep -q "Somebody is here\." \
    && curl -sf "$MAILPIT/api/v1/message/$id" | jq -r .Text | grep -q "/support/$ticket_id"
}
retry 90 answer_is_in_the_mail

echo "10g2. the voice says a name nobody has recorded, only for people who are signed in"
[[ $(curl -s -o /dev/null -w '%{http_code}' -X POST "$WEB/api/speech/say" -H 'Content-Type: application/json' -d '{"text":"Чашка"}') == 401 ]] \
  || { echo "a stranger can make the voice speak" >&2; exit 1; }
curl -sf -X POST "$WEB/api/speech/say" "${auth[@]}" -d '{"text":"Ключі від дачі бабусі Орисі"}' -o /tmp/smoke-name.mp3 -w '%{content_type}' | grep -q '^audio/mpeg' \
  || { echo "the voice said nothing" >&2; exit 1; }
# A second takes about 4 kB; less than one second would be a broken sound.
(( $(wc -c </tmp/smoke-name.mp3) > 4000 )) || { echo "the sound is too short" >&2; exit 1; }

echo "10h. admin statistics are for admins only"
[[ $(curl -s -o /dev/null -w '%{http_code}' "$WEB/api/admin/stats" -H "Authorization: Bearer $access") == 403 ]] \
  || { echo "a regular user could read admin statistics" >&2; exit 1; }

echo "10i. A dataset of the catalogue's photos is ready at once and is trained on the server an admin has connected"
starter() { curl -sf "$WEB/api/catalog/starter" -H "Authorization: Bearer $access"; }
starter_ready() { starter | jq -e .ready >/dev/null; }
retry 300 starter_ready
keys_class=$(starter | jq -r '.classes[] | select(.key == "keys") | .id')
copy_id=$(curl -sf -X POST "$WEB/api/catalog/datasets" "${auth[@]}" \
  -d "$(jq -n --arg c "$keys_class" '{name:"Ключі", classIds:[$c]}')" | jq -r .id)
curl -sf -X POST "$WEB/api/catalog/datasets/$copy_id/send" -H "Authorization: Bearer $access" | jq -e '.status == "Ready"' >/dev/null \
  || { echo "a dataset of catalogue photos has to be ready at once" >&2; exit 1; }
training_knows_copy() {
  curl -sf "$WEB/api/training/datasets" -H "Authorization: Bearer $access" | jq -e --arg id "$copy_id" 'any(.[]; .id == $id)' >/dev/null
}
retry 60 training_knows_copy
[[ $(curl -s -o /dev/null -w '%{http_code}' "$WEB/api/training/computers" -H "Authorization: Bearer $access") == 403 ]] \
  || { echo "a regular user could read which computers train models" >&2; exit 1; }
computer=$(curl -sf -X POST "$WEB/api/training/computers" -H "Authorization: Bearer $staff_access" -H 'Content-Type: application/json' \
  -d '{"name":"smoke-computer","place":"RemoteServer"}')
computer_key=$(jq -r .key <<<"$computer")
job_id=$(curl -sf -X POST "$WEB/api/training/jobs" "${auth[@]}" \
  -d "$(jq -n --arg d "$copy_id" '{datasetId:$d, epochs:2, name:"Де мої ключі", purpose:"Home"}')" | jq -r .id)
# The same program as connect.sh starts, without the hours of real training: it downloads every photo and uploads a model.
uv sync --quiet --locked --no-dev --project "$repo/service/ml-worker"
Site__Url="$WEB" Site__Key="$computer_key" Worker__Trainer=fake \
  uv run --quiet --no-sync --project "$repo/service/ml-worker" ml-worker >/tmp/smoke-worker.log 2>&1 &
pids+=($!)
job() { curl -sf "$WEB/api/training/jobs/$job_id" -H "Authorization: Bearer $access"; }
job_over() { job | jq -e '.status == "Succeeded" or .status == "Failed"' >/dev/null; }
retry 180 job_over || { cat /tmp/smoke-worker.log >&2; exit 1; }
[[ $(job | jq -r '"\(.status) \(.place)"') == "Succeeded RemoteServer" ]] || { job >&2; cat /tmp/smoke-worker.log >&2; exit 1; }
kill "${pids[-1]}" 2>/dev/null || true
curl -sf -X DELETE "$WEB/api/training/computers/$(jq -r .id <<<"$computer")" -H "Authorization: Bearer $staff_access"
model_url="$WEB/api/training/models/$(job | jq -r .modelId)"
curl -sf "$model_url" -H "Authorization: Bearer $access" \
  | jq -e '.model.name == "Де мої ключі" and .model.purpose == "Home" and (.evaluation.classes | length == 1)' >/dev/null \
  || { echo "the model has no name or no detailed quality" >&2; exit 1; }
# What the pretending trainer "made" does not load anywhere, so its quality is too low for other people to get it.
curl -s -X POST "$model_url/share" "${auth[@]}" -d '{"author":"Smoke"}' | jq -e '.code == "QualityTooLow"' >/dev/null \
  || { echo "a model that sees too little could be given to other people" >&2; exit 1; }

echo "10j. The real agent installs a package with the ready-made model and the user's own keys"
keys_id=$(curl -sf -X POST "$WEB/api/catalog/datasets" "${auth[@]}" \
  -d "$(jq -n --arg c "$keys_class" '{name:"мої ключі", classIds:[$c], kind:"personal"}')" | jq -r .id)
for photo in "${keys_photos[@]}"; do
  upload=$(curl -sf -X POST "$WEB/api/catalog/datasets/$keys_id/images" "${auth[@]}" -d '{"contentType":"image/jpeg","fileName":"keys.jpg"}')
  curl -sf -X PUT "$(jq -r .uploadUrl <<<"$upload")" -H 'Content-Type: image/jpeg' --data-binary @"$photo" -o /dev/null
  curl -sf -X POST "$WEB/api/catalog/datasets/$keys_id/images/$(jq -r .id <<<"$upload")/complete" -H "Authorization: Bearer $access" -o /dev/null
done
keys_photos_processed() {
  curl -sf "$WEB/api/catalog/datasets/$keys_id/images" -H "Authorization: Bearer $access" | jq -e 'map(select(.status == "Processed")) | length == 3' >/dev/null
}
retry 120 keys_photos_processed
curl -sf -X POST "$WEB/api/catalog/datasets/$keys_id/personal/ready" -H "Authorization: Bearer $access" -o /dev/null
devices_knows_keys() {
  curl -sf "$WEB/api/devices/personal-items" -H "Authorization: Bearer $access" | jq -e --arg id "$keys_id" 'any(.[]; .id == $id)' >/dev/null
}
retry 60 devices_knows_keys
starter_model() { curl -sf "$WEB/api/devices/models" -H "Authorization: Bearer $access" | jq -ec 'first(.[] | select(.starter))'; }
retry 60 starter_model >/dev/null
[[ $(starter_model | jq -r .hasBlob) == true ]] || { echo "the ready-made model has no file for the OAK-D" >&2; exit 1; }
starter_model | jq -e '.quality.photos > 0 and (.quality.items | length > 0)' >/dev/null \
  || { echo "nobody can see how good the ready-made model is" >&2; exit 1; }
wearable=$(mktemp -d)
agent() { uv run --quiet --no-sync --project "$repo/device/agent" sensepath-agent --home "$wearable" --service "$WEB/api/devices" "$@"; }
uv sync --quiet --locked --no-dev --project "$repo/device/agent"
agent connect --name smoke-agent &
connecting=$!
visible_agent() { curl -sf "$WEB/api/devices/visible-devices" -H "Authorization: Bearer $access" | jq -er '.[] | select(.name == "smoke-agent") | .id'; }
retry 30 visible_agent >/dev/null
curl -sf -X POST "$WEB/api/devices/visible-devices/$(visible_agent)/pair" -H "Authorization: Bearer $access" -o /dev/null
wait "$connecting" || { echo "the agent did not learn that it was paired" >&2; exit 1; }
package_id=$(curl -sf -X POST "$WEB/api/devices/packages" "${auth[@]}" -d "{\"modelId\":\"$(starter_model | jq -r .id)\"}" | jq -r .id)
package() { curl -sf "$WEB/api/devices/packages" -H "Authorization: Bearer $access" | jq -c --arg id "$package_id" '.[] | select(.id == $id)'; }
package_over() { package | jq -e '.status != "Requested"' >/dev/null; }
retry 120 package_over
[[ $(package | jq -r .status) == Ready ]] || { echo "the package was not built: $(package)" >&2; exit 1; }
synced=$(agent sync) || { echo "$synced" >&2; exit 1; }
[[ $synced == *"Installed package $package_id"* ]] || { echo "the agent installed something else: $synced" >&2; exit 1; }
[[ -s $wearable/packages/$package_id/model/detector.blob ]] || { echo "no OAK-D model in the package" >&2; exit 1; }
[[ -s $wearable/packages/$package_id/specialists/own-things.onnx ]] || { echo "no model for own things in the package" >&2; exit 1; }

echo "10k. The real runtime with that package names the user's own keys on a photo"
uv sync --quiet --locked --no-dev --extra webcam --project "$repo/device/runtime"
said=$(printf 'down\ncenter\nlong-center\nlong-center\n' | uv run --quiet --no-sync --project "$repo/device/runtime" \
  sensepath-runtime --home "$wearable" --camera photo --photo "${keys_photos[0]}" 2>/tmp/smoke-runtime.log)
echo "$said"
cat /tmp/smoke-runtime.log >&2
! grep -q "compared by colours only" /tmp/smoke-runtime.log || { echo "the model for own things does not run" >&2; exit 1; }
grep -qi "мої ключі" <<<"$said" || { echo "the device did not recognise the user's keys" >&2; exit 1; }

echo "11. Traces of gateway, identity, catalog, media, training, devices, billing and support reach Tempo"
kubectl -n "$NAMESPACE" port-forward svc/lgtm 3200:3200 >/dev/null 2>&1 &
pids+=($!)
has_traces() {
  for svc in gateway identity catalog media training devices billing support; do
    curl -sf "http://localhost:3200/api/search?tags=service.name%3D$svc&limit=1" | jq -e '.traces | length > 0' >/dev/null || return 1
  done
}
retry 90 has_traces

echo "11a. Logs hold events, not every query to the database"
for svc in identity catalog training devices billing support; do
  queries=$(kubectl -n "$NAMESPACE" logs "deployment/$svc" | grep -c 'Executed DbCommand' || true)
  [[ $queries == 0 ]] || { echo "$svc logged $queries database queries" >&2; exit 1; }
done

echo "12. The nightly backup brings lost data back (here it goes to another bucket of the same storage)"
kubectl -n "$NAMESPACE" apply -f - <<YAML
apiVersion: v1
kind: Secret
metadata: { name: backup-target }
stringData:
  RCLONE_CONFIG_TARGET_TYPE: s3
  RCLONE_CONFIG_TARGET_PROVIDER: Other
  RCLONE_CONFIG_TARGET_ENDPOINT: http://seaweedfs:8333
  RCLONE_CONFIG_TARGET_ACCESS_KEY_ID: "${main_key%%:*}"
  RCLONE_CONFIG_TARGET_SECRET_ACCESS_KEY: "${main_key#*:}"
YAML
render() { helm template sensepath "$(dirname "$0")/helm/sensepath" --set backup.enabled=true "$@"; }
finish() { # finish <job>
  kubectl -n "$NAMESPACE" wait "job/$1" --for=condition=complete --timeout=5m \
    || { kubectl -n "$NAMESPACE" logs "job/$1" --all-containers --prefix >&2; return 1; }
  kubectl -n "$NAMESPACE" delete job "$1"
}
render -s templates/backup.yaml | kubectl -n "$NAMESPACE" apply -f -
kubectl -n "$NAMESPACE" create job backup-now --from=cronjob/backup
finish backup-now
kubectl -n "$NAMESPACE" delete cronjob backup

[[ $(storage "$main_key" "$photo_path" -X DELETE) == 204 ]] || { echo "could not delete the photo" >&2; exit 1; }
kubectl -n "$NAMESPACE" exec postgres-0 -- psql -U postgres -qc 'DROP DATABASE support WITH (FORCE)'

# The same steps as in azure/README.md.
kubectl -n "$NAMESPACE" scale deployment --all --replicas=0
render --set-string backup.restoreFrom="$(date -u +%F)" -s templates/restore.yaml | kubectl -n "$NAMESPACE" apply -f -
finish restore
kubectl -n "$NAMESPACE" scale deployment --all --replicas=1
kubectl -n "$NAMESPACE" rollout status deployment --timeout=5m

[[ $(storage "$main_key" "$photo_path") == 200 ]] || { echo "the photo did not come back" >&2; exit 1; }
known=$(letters | jq '.messages | length')
code_id=$(post /auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" | jq -er .codeId)
retry 60 letters_are $((known + 1))
access=$(post /auth/code/confirm "$(jq -n --arg i "$code_id" --arg c "$(words)" '{codeId:$i, code:$c}')" | jq -er .accessToken)
ticket_is_back() { curl -sf "$WEB/api/support/tickets" -H "Authorization: Bearer $access" | jq -e --arg id "$ticket_id" 'any(.[]; .id == $id)' >/dev/null; }
retry 60 ticket_is_back

echo "13. A deleted account leaves nothing behind"
item_photo_path=$(curl -sf "$WEB/api/catalog/datasets/$item_id/images" -H "Authorization: Bearer $access" | jq -r '.[0].downloadUrl' | sed -E 's#^https?://[^/]+##; s#[?].*##')
[[ $(storage "$main_key" "$item_photo_path") == 200 ]] || { echo "the item's photo is not in storage" >&2; exit 1; }
delete_account() { # delete_account <words> -> HTTP status
  curl -s -o /dev/null -w '%{http_code}' -X POST "$WEB/api/identity/users/me/delete" -H "Authorization: Bearer $access" \
    -H 'Content-Type: application/json' -d "$(jq -n --arg i "$code_id" --arg c "$1" '{codeId:$i, code:$c}')"
}
known=$(letters | jq '.messages | length')
code_id=$(post /users/me/delete/code '{}' -H "Authorization: Bearer $access" | jq -r .codeId)
retry 60 letters_are $((known + 1))
[[ $(delete_account wrong) == 400 ]] || { echo "an open session was enough to delete the account" >&2; exit 1; }
[[ $(delete_account "$(words)") == 204 ]] || { echo "could not delete the account" >&2; exit 1; }
# Every table of every service, except sent events (gone after a week), paid payments (kept for the books)
# and the bare ids of deleted people (kept for 30 days, so that a late event brings nothing back).
traces_of_user() {
  for db in identity catalog training devices billing support; do
    { kubectl -n "$NAMESPACE" exec postgres-0 -- pg_dump -U postgres --data-only \
      --exclude-table='*.outbox_messages' --exclude-table='*.payments' \
      --exclude-table='*.deleted_people' "$db" || echo "cannot look for $user_id"; } \
      | { grep -e "$user_id" -e "$EMAIL" || true; } | sed "s/^/$db: /"
  done
}
nothing_left() { [[ -z $(traces_of_user) ]]; }
retry 60 nothing_left || { traces_of_user >&2; exit 1; }
photos_are_gone() { [[ $(storage "$main_key" "$photo_path") == 404 && $(storage "$main_key" "$item_photo_path") == 404 ]]; }
retry 180 photos_are_gone

echo "14. Nothing was killed for using too much memory"
killed=$(kubectl -n "$NAMESPACE" get pods -o json | jq -r '.items[] | .metadata.name as $pod | .status.containerStatuses[]?
  | select(.lastState.terminated.reason == "OOMKilled" or .state.terminated.reason == "OOMKilled") | "\($pod): \(.name)"')
[[ -z $killed ]] || { echo "killed for using too much memory: $killed" >&2; exit 1; }

echo "Smoke test passed."
