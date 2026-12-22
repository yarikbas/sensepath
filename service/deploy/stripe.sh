#!/usr/bin/env bash
# Turns on payments through Stripe in test mode: Stripe's real page, test cards, no money.
# Works on the cluster kubectl points at: the local one after up.sh, or Azure after azure/up.sh.
#
#   service/deploy/stripe.sh        asks for the key and keeps it only in the cluster
#   service/deploy/stripe.sh off    back to SensePath's own test page
#
# Optional: STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET instead of the questions.
set -euo pipefail

NAMESPACE=sensepath
echo "Cluster: $(kubectl config current-context)"

if [[ ${1:-} == off ]]; then
  kubectl -n "$NAMESPACE" delete secret billing-payments --ignore-not-found
else
  if [[ -z ${STRIPE_SECRET_KEY:-} ]]; then
    read -rsp "Stripe secret test key, sk_test_... (nothing is shown while you type): " STRIPE_SECRET_KEY; echo
    read -rsp "Webhook secret, whsec_... (Enter to go without): " STRIPE_WEBHOOK_SECRET; echo
  fi
  [[ $STRIPE_SECRET_KEY =~ ^(sk|rk[a-z]*)_test_[A-Za-z0-9_]+$ ]] || { echo "This is not a secret test key: it starts with sk_test_ or rk_test_." >&2; exit 1; }
  [[ -z ${STRIPE_WEBHOOK_SECRET:-} || $STRIPE_WEBHOOK_SECRET =~ ^whsec_[A-Za-z0-9+/=]+$ ]] || { echo "This is not a webhook secret: it starts with whsec_." >&2; exit 1; }
  kubectl -n "$NAMESPACE" apply -f - <<YAML
apiVersion: v1
kind: Secret
metadata: { name: billing-payments }
stringData:
  Payments__Provider: Stripe
  Payments__StripeSecretKey: "$STRIPE_SECRET_KEY"
  Payments__StripeWebhookSecret: "${STRIPE_WEBHOOK_SECRET:-}"
YAML
fi

# A running billing reads the key only when it starts.
kubectl -n "$NAMESPACE" rollout restart deployment/billing
kubectl -n "$NAMESPACE" rollout status deployment/billing --timeout 5m
