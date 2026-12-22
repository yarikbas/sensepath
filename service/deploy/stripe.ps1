# Windows version of stripe.sh: turns on payments through Stripe in test mode (test cards, no money).
# Works on the cluster kubectl points at: the local one after up.ps1, or Azure after azure/up.ps1.
#
#   .\service\deploy\stripe.ps1        asks for the key and keeps it only in the cluster
#   .\service\deploy\stripe.ps1 off    back to SensePath's own test page
#
# Optional: $env:STRIPE_SECRET_KEY and $env:STRIPE_WEBHOOK_SECRET instead of the questions.
param([ValidateSet('on', 'off')][string]$Mode = 'on')
$ErrorActionPreference = 'Stop'

function Run([string]$exe, [string[]]$arguments) {
  & $exe @arguments
  if ($LASTEXITCODE -ne 0) { throw "$exe $($arguments[0..2] -join ' ') failed ($LASTEXITCODE)" }
}

function Ask([string]$question) { [Net.NetworkCredential]::new('', (Read-Host $question -AsSecureString)).Password }

$namespace = 'sensepath'
Write-Host "Cluster: $(Run kubectl @('config', 'current-context'))"

if ($Mode -eq 'off') {
  Run kubectl @('-n', $namespace, 'delete', 'secret', 'billing-payments', '--ignore-not-found')
} else {
  $key = $env:STRIPE_SECRET_KEY
  $webhook = $env:STRIPE_WEBHOOK_SECRET
  if (-not $key) {
    $key = Ask 'Stripe secret test key, sk_test_...'
    $webhook = Ask 'Webhook secret, whsec_... (Enter to go without)'
  }
  if ($key -cnotmatch '^(sk|rk[a-z]*)_test_[A-Za-z0-9_]+$') { throw 'This is not a secret test key: it starts with sk_test_ or rk_test_.' }
  if ($webhook -and $webhook -cnotmatch '^whsec_[A-Za-z0-9+/=]+$') { throw 'This is not a webhook secret: it starts with whsec_.' }
  @"
apiVersion: v1
kind: Secret
metadata: { name: billing-payments, namespace: $namespace }
stringData:
  Payments__Provider: Stripe
  Payments__StripeSecretKey: "$key"
  Payments__StripeWebhookSecret: "$webhook"
"@ | kubectl apply -f -
  if ($LASTEXITCODE -ne 0) { throw 'kubectl apply billing-payments failed' }
}

# A running billing reads the key only when it starts.
Run kubectl @('-n', $namespace, 'rollout', 'restart', 'deployment/billing')
Run kubectl @('-n', $namespace, 'rollout', 'status', 'deployment/billing', '--timeout', '5m')
