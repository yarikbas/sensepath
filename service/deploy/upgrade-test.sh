#!/usr/bin/env bash
# Does what people have in an older version live on in this one?
#   upgrade-test.sh prepare <folder>   on the older version: a person with photos, own keys, settings, a paid month and a device
#   upgrade-test.sh check <folder>     after up.sh of this version: the same person, the same files, then a new package
# The folder keeps what the second step has to find again. Nothing is cleaned: the cluster is thrown away afterwards.
# `prepare` may use only what the older version already has. Needs: curl, jq, kubectl, uv.
set -euo pipefail

step=${1:?prepare or check}
state=$(mkdir -p "${2:?a folder}" && cd "$2" && pwd)
WEB=${WEB:-http://localhost:8080}
MAILPIT=${MAILPIT:-http://localhost:8025}
NAMESPACE=${NAMESPACE:-sensepath}
PASSWORD="Upgrade-test1"
repo=$(cd "$(dirname "$0")/../.." && pwd)
# The programs of the older version, when there is one: devices are not updated together with the service.
DEVICE=${DEVICE:-$repo/device}
keys_photos=("$repo"/service/catalog/starter/photos/{oi-055d6d9576c7fcf4,oi-0e3893511f460611,oi-163941f23842464c}.jpg)

fail() { echo "$*" >&2; exit 1; }
retry() { # retry <seconds> <command...>
  local deadline=$((SECONDS + $1)); shift
  until "$@"; do
    if (( SECONDS > deadline )); then echo "timed out: $*" >&2; return 1; fi
    sleep 3
  done
}
keep() { printf '%s' "$2" > "$state/$1"; }
kept() { cat "$state/$1"; }
api() { curl -sf "$WEB/api$1" -H "Authorization: Bearer $access" "${@:2}"; }
send() { api "$2" -X "$1" -H 'Content-Type: application/json' -d "$3" "${@:4}"; } # send <method> <path> <json> [curl arguments...]
refresh() { curl -sf -X POST "$WEB/api/identity/auth/refresh" -H 'Content-Type: application/json' -d "$(jq '{refreshToken}' <<<"$1")"; }
agent() { uv run --quiet --no-sync --project "$DEVICE/agent" sensepath-agent --home "$state/wearable" --service "$WEB/api/devices" "$@"; }

runtime() { uv run --quiet --no-sync --project "$1" "${@:2}" --home "$state/wearable" 2>"$state/runtime.log"; }
names_keys() { # names_keys <runtime project>: starts it with the installed package and shows it a photo of the keys
  local said photo=${keys_photos[0]}
  uv sync --quiet --locked --no-dev --extra webcam --project "$1"
  if runtime "$1" sensepath-runtime --help | grep -q -- --photo; then
    said=$(printf 'down\ncenter\nlong-center\nlong-center\n' | runtime "$1" sensepath-runtime --camera photo --photo "$photo") || { cat "$state/runtime.log" >&2; return 1; }
  else # A version before the photo camera sees the photo through its webcam, and needs a moment to look.
    said=$({ sleep 10; echo down; sleep 3; echo center; sleep 5; printf 'long-center\nlong-center\n'; } |
      runtime "$1" python "$repo/service/deploy/photo-as-webcam.py" "$photo" --camera webcam) || { cat "$state/runtime.log" >&2; return 1; }
  fi
  echo "$said"
  grep -q "[Мм]ої ключі" <<<"$said" || { cat "$state/runtime.log" >&2; return 1; }
}

package() { api /devices/packages | jq -ec --arg id "$package_id" '.[] | select(.id == $id)'; }
package_over() { package | jq -e '.status != "Requested"' >/dev/null; }
package_file() { api "/devices/packages/$package_id/file" -o "$1"; }
starter_models() { api /devices/models | jq -ec 'map(select(.starter)) | if length > 0 then . else empty end'; }

visible_device() { api /devices/visible-devices | jq -er '.[] | select(.name == "before") | .id'; }
connect_device() {
  if ! agent connect --help >/dev/null 2>&1; then # A version before ADR-0012 pairs with a code.
    agent pair "$(api /devices/pairing-codes -X POST | jq -r .code)" --name before
    return
  fi
  agent connect --name before &
  local connecting=$!
  retry 30 visible_device >/dev/null
  api "/devices/visible-devices/$(visible_device)/pair" -X POST -o /dev/null
  wait "$connecting" || fail "the agent did not learn that it was paired"
}

prepare() {
  kubectl -n "$NAMESPACE" rollout status deployment --timeout=5m
  retry 120 curl -sf -o /dev/null "$WEB/"

  echo "1. A person registers and signs in"
  email="upgrade-$(date +%s)-$RANDOM@example.com"
  post() { curl -sf -X POST "$WEB/api/identity$1" -H 'Content-Type: application/json' -d "$2"; }
  register() { post /auth/register "$(jq -n --arg e "$email" '{email:$e, displayName:"Before", preferredLanguage:"uk"} + $ARGS.named | del(.e)' "$@")" | jq -er .codeId; }
  # A version before the password at registration sets it with the words of the letter; a newer one refuses to register without it.
  if code_id=$(register 2>/dev/null); then password_later=1; else password_later=; code_id=$(register --arg password "$PASSWORD"); fi
  letter() { curl -sf "$MAILPIT/api/v1/search?query=to:$email" | jq -er '.messages[0].Subject'; }
  retry 60 letter >/dev/null
  words=$(letter | sed 's/.*: *//')
  if [[ $password_later ]]; then
    tokens=$(post /auth/set-password "$(jq -n --arg i "$code_id" --arg c "$words" --arg p "$PASSWORD" '{codeId:$i, code:$c, password:$p}')")
  else
    tokens=$(post /auth/code/confirm "$(jq -n --arg i "$code_id" --arg c "$words" '{codeId:$i, code:$c}')")
  fi
  access=$(jq -r .accessToken <<<"$tokens")
  send PUT /identity/users/me/roles '{"roles":["user","helper"]}' -o /dev/null
  tokens=$(refresh "$tokens")
  access=$(jq -r .accessToken <<<"$tokens")
  keep email "$email"
  keep tokens "$tokens"

  echo "2. Takes a copy of the ready-made photos and adds own keys"
  starter_ready() { api /catalog/starter | jq -e .ready >/dev/null; }
  retry 300 starter_ready
  keys_class=$(api /catalog/starter | jq -r '.classes[] | select(.key == "keys") | .id')
  keep copy "$(send POST /catalog/starter/copy "$(jq -n --arg c "$keys_class" '{name:"Дім", classIds:[$c]}')" | jq -r .id)"
  keep copy-photos "$(api "/catalog/datasets/$(kept copy)/images" | jq length)"
  api /catalog/photo-consent -X POST -o /dev/null
  item_id=$(send POST /catalog/datasets "$(jq -n --arg c "$keys_class" '{name:"мої ключі", classIds:[$c], kind:"personal"}')" | jq -r .id)
  for photo in "${keys_photos[@]}"; do
    upload=$(send POST "/catalog/datasets/$item_id/images" '{"contentType":"image/jpeg","fileName":"keys.jpg"}')
    curl -sf -X PUT "$(jq -r .uploadUrl <<<"$upload")" -H 'Content-Type: image/jpeg' --data-binary @"$photo" -o /dev/null
    api "/catalog/datasets/$item_id/images/$(jq -r .id <<<"$upload")/complete" -X POST -o /dev/null
  done
  photos_processed() { api "/catalog/datasets/$item_id/images" | jq -e 'map(select(.status == "Processed")) | length == 3' >/dev/null; }
  retry 120 photos_processed
  api "/catalog/datasets/$item_id/personal/ready" -X POST -o /dev/null
  devices_knows_item() { api /devices/personal-items | jq -e --arg id "$item_id" 'any(.[]; .id == $id)' >/dev/null; }
  retry 60 devices_knows_item
  keep item "$item_id"

  echo "3. Pays for a month, changes the settings and writes to support"
  on_trial() { api /billing/account | jq -e '.status == "trial"' >/dev/null; }
  retry 30 on_trial
  order=$(send POST /billing/subscription '{"months":1,"useCredits":false}' | jq -r .checkout.fields.order_id)
  api /billing/payments/callback -X POST --data-urlencode "order_id=$order" --data-urlencode status=success -o /dev/null
  keep paid-until "$(api /billing/account | jq -er .paidUntil)"
  send PUT /devices/config "$(api /devices/config | jq -c '.settings | .volume = 70')" -o /dev/null
  keep config "$(api /devices/config | jq -c '[.version, .settings.volume]')"
  keep ticket "$(send POST /support/tickets '{"subject":"Before","text":"Is anybody there?"}' | jq -r .id)"

  echo "4. Has a device with a package"
  retry 120 starter_models >/dev/null
  package_id=$(send POST /devices/packages "{\"modelId\":\"$(starter_models | jq -r '.[0].id')\"}" | jq -r .id)
  retry 120 package_over
  package | jq -e '.status == "Ready"' >/dev/null || fail "the package was not built: $(package)"
  package_file "$state/package.zip"
  keep package "$package_id"
  uv sync --quiet --locked --no-dev --project "$DEVICE/agent"
  connect_device
  [[ $(agent sync) == *"Installed package $package_id"* ]] || fail "the agent did not install the package"
  echo "Ready for the upgrade."
}

check() {
  kubectl -n "$NAMESPACE" rollout status deployment --timeout=5m
  retry 120 curl -sf -o /dev/null "$WEB/"

  echo "1. The open session goes on, and the old password works"
  access=$(refresh "$(kept tokens)" | jq -er .accessToken) || fail "the session of before the upgrade was lost"
  email=$(kept email)
  old_letter=$(curl -sf "$MAILPIT/api/v1/search?query=to:$email" | jq -r '.messages[0].ID')
  code_id=$(curl -sf -X POST "$WEB/api/identity/auth/login" -H 'Content-Type: application/json' \
    -d "$(jq -n --arg e "$email" --arg p "$PASSWORD" '{email:$e, password:$p}')" | jq -er .codeId) || fail "the old password does not work"
  new_letter() { curl -sf "$MAILPIT/api/v1/search?query=to:$email" | jq -er --arg old "$old_letter" '.messages[0] | select(.ID != $old) | .Subject'; }
  retry 60 new_letter >/dev/null
  access=$(curl -sf -X POST "$WEB/api/identity/auth/code/confirm" -H 'Content-Type: application/json' \
    -d "$(jq -n --arg i "$code_id" --arg c "$(new_letter | sed 's/.*: *//')" '{codeId:$i, code:$c}')" | jq -er .accessToken)
  api /identity/users/me | jq -e --arg e "$(kept email)" '.email == $e and .displayName == "Before"' >/dev/null || fail "the profile changed"

  echo "2. The photos are there, and the ready-made ones have got their authors"
  copy="/catalog/datasets/$(kept copy)"
  [[ $(api "$copy/images" | jq length) == "$(kept copy-photos)" ]] || fail "photos of the copy are missing"
  curl -sf "$(api "$copy/images" | jq -r '.[0].downloadUrl')" -o "$state/photo.jpg" || fail "a photo of the copy cannot be opened"
  credited() { api "$copy/annotations" | jq -e 'length > 0 and all(.credit.license != null)' >/dev/null; }
  retry 180 credited || fail "ready-made photos have no author"
  item="/catalog/datasets/$(kept item)"
  api "$item" | jq -e '.status == "Ready"' >/dev/null || fail "the own item is not ready any more"
  curl -sf "$(api "$item/images" | jq -r '.[0].downloadUrl')" -o "$state/photo.jpg" || fail "a photo of the own item cannot be opened"
  api /devices/personal-items | jq -e --arg id "$(kept item)" 'any(.[]; .id == $id and .photos == 3)' >/dev/null || fail "devices forgot the own item"

  echo "3. So are the subscription, the settings and the ticket"
  [[ $(api /billing/account | jq -r .paidUntil) == "$(kept paid-until)" ]] || fail "the paid time changed"
  [[ $(api /devices/config | jq -c '[.version, .settings.volume]') == "$(kept config)" ]] || fail "the settings changed"
  api /support/tickets | jq -e --arg id "$(kept ticket)" 'any(.[]; .id == $id)' >/dev/null || fail "the ticket is gone"

  echo "4. The old package is the same file, and the old device trusts the service"
  package_id=$(kept package)
  package | jq -e '.status == "Ready"' >/dev/null || fail "the old package is not ready any more: $(package)"
  package_file "$state/again.zip"
  cmp "$state/package.zip" "$state/again.zip" || fail "the old package has changed"
  uv sync --quiet --locked --no-dev --project "$DEVICE/agent"
  agent sync >"$state/sync.log" || fail "the device cannot reach the service: $(cat "$state/sync.log")"
  ! grep -q "Installed package" "$state/sync.log" || fail "the device installed something nobody asked for"

  echo "5. A new package has the newest ready-made model, and the device names the same keys"
  shipped() { # Only this version counts how good a model is and says so.
    starter_models | jq -e 'max_by(.publishedAt) | .quality.photos > 0 and .hasBlob' >/dev/null
  }
  retry 300 shipped || fail "the ready-made model of this version did not arrive"
  starter_models | jq -e --arg id "$(package | jq -r .modelId)" 'any(.[]; .id == $id)' >/dev/null || fail "the model of the old package is gone"
  package_id=$(send POST /devices/packages "{\"modelId\":\"$(starter_models | jq -r 'max_by(.publishedAt).id')\"}" | jq -r .id)
  retry 120 package_over
  package | jq -e '.status == "Ready"' >/dev/null || fail "the new package was not built: $(package)"
  [[ $(agent sync) == *"Installed package $package_id"* ]] || fail "the old device did not install the new package"
  names_keys "$DEVICE/runtime" || fail "the old device did not recognise the keys of before the upgrade"
  [[ $DEVICE == "$repo/device" ]] || names_keys "$repo/device/runtime" || fail "an updated device did not recognise the keys of before the upgrade"

  echo "6. No service has put a message aside"
  for db in identity catalog training devices billing support; do
    table=$(kubectl -n "$NAMESPACE" exec postgres-0 -- psql -U postgres -d "$db" -Atc \
      "select format('%I.%I', schemaname, tablename) from pg_tables where tablename = 'dead_letters'")
    [[ -z $table ]] && continue
    letters=$(kubectl -n "$NAMESPACE" exec postgres-0 -- psql -U postgres -d "$db" -Atc "select count(*) from $table")
    [[ $letters == 0 ]] || { kubectl -n "$NAMESPACE" exec postgres-0 -- psql -U postgres -d "$db" -xc "select * from $table limit 5" >&2; fail "$db put $letters messages aside"; }
  done
  echo "Upgrade test passed."
}

case $step in
  prepare | check) "$step" ;;
  *) fail "prepare or check, not $step" ;;
esac
