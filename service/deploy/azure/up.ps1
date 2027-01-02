# Windows version of up.sh: creates (or updates) SensePath on AKS and prints its address.
# Run from the repository root after `az login`. Needs: az (with bicep), kubectl, helm.
#
#   $env:GHCR_USER = '<github login>'; $env:GHCR_TOKEN = '<token with read:packages>'
#   $env:ACME_EMAIL = '<your email>'; ./service/deploy/azure/up.ps1
#
# The first run asks for the Gmail address that sends the letters and its app password.
# Optional variables are the same as in up.sh.
$ErrorActionPreference = 'Stop'

function Run($exe, [string[]]$arguments) {
  & $exe @arguments
  if ($LASTEXITCODE -ne 0) { throw "$exe $($arguments[0..2] -join ' ') failed ($LASTEXITCODE)" }
}

function Apply($what, $yaml) {
  $yaml | kubectl apply -f -
  if ($LASTEXITCODE -ne 0) { throw "kubectl apply $what failed" }
}

foreach ($name in 'GHCR_USER', 'GHCR_TOKEN', 'ACME_EMAIL') {
  if (-not [Environment]::GetEnvironmentVariable($name)) { throw "Set `$env:$name first (see the header of this script)." }
}
$resourceGroup = if ($env:RESOURCE_GROUP) { $env:RESOURCE_GROUP } else { 'sensepath' }
$location = if ($env:LOCATION) { $env:LOCATION } else { 'westeurope' }
$cluster = if ($env:CLUSTER) { $env:CLUSTER } else { 'sensepath' }
$nodeSize = if ($env:NODE_SIZE) { $env:NODE_SIZE } else { 'Standard_D2as_v5' }
$adminEmail = if ($env:ADMIN_EMAIL) { $env:ADMIN_EMAIL } else { $env:ACME_EMAIL }
$namespace = 'sensepath'
$state = 'service/deploy/azure/.name'
if ($env:NAME) { $name = $env:NAME } else {
  # Public names must be unique in the region; keep the first random one for later runs.
  if (-not (Test-Path $state)) { 'sensepath-' + (-join ((48..57) + (97..102) | Get-Random -Count 6 | ForEach-Object { [char]$_ })) | Set-Content $state }
  $name = (Get-Content $state).Trim()
}
$hostName = "$name.$location.cloudapp.azure.com"
if ($env:TAG) { $tag = $env:TAG } else {
  Run git @('fetch', '--quiet', 'origin', 'main')
  $tag = Run git @('rev-parse', 'origin/main')
}
Write-Host "Version $tag (its `"images`" workflow on GitHub must be green)"

# A new subscription has these services switched off; for a used one this changes nothing.
foreach ($provider in 'ContainerService', 'Compute', 'Network', 'Storage') {
  Run az @('provider', 'register', '--namespace', "Microsoft.$provider", '--wait')
}

Run az @('group', 'create', '--name', $resourceGroup, '--location', $location, '--output', 'none')
$account = Run az @('deployment', 'group', 'create', '--resource-group', $resourceGroup,
  '--template-file', 'service/deploy/azure/main.bicep', '--parameters', "clusterName=$cluster", "nodeSize=$nodeSize",
  '--query', 'properties.outputs.backupAccount.value', '--output', 'tsv')
Run az @('aks', 'get-credentials', '--resource-group', $resourceGroup, '--name', $cluster, '--overwrite-existing')
Apply 'namespace' (Run kubectl @('create', 'namespace', $namespace, '--dry-run=client', '-o', 'yaml'))

# The mailbox that sends the letters: asked once, kept only in the cluster.
$mailChanged = $false
if ($env:SMTP_USER -or -not (Run kubectl @('-n', $namespace, 'get', 'secret', 'identity-email', '--ignore-not-found', '-o', 'name'))) {
  $smtpUser = if ($env:SMTP_USER) { $env:SMTP_USER } else { Read-Host 'Gmail address that sends the letters' }
  $smtpPassword = if ($env:SMTP_PASSWORD) { $env:SMTP_PASSWORD } else {
    [Net.NetworkCredential]::new('', (Read-Host 'Its app password' -AsSecureString)).Password
  }
  if (-not $smtpUser -or -not $smtpPassword) { throw 'Without a mailbox nobody can register.' }
  Apply 'identity-email' @"
apiVersion: v1
kind: Secret
metadata: { name: identity-email, namespace: $namespace }
stringData:
  Email__Username: "$smtpUser"
  Email__FromAddress: "$smtpUser"
  Email__Password: "$($smtpPassword -replace ' ', '')"
"@
  $mailChanged = $true
}

# The nightly copy may add, read and replace files in one container, not delete them. Every run renews the key for a year.
$accountKey = Run az @('storage', 'account', 'keys', 'list', '--resource-group', $resourceGroup, '--account-name', $account,
  '--query', '[0].value', '--output', 'tsv')
$expiry = (Get-Date).ToUniversalTime().AddYears(1).ToString("yyyy-MM-01'T00:00Z'")
$sas = Run az @('storage', 'container', 'generate-sas', '--account-name', $account, '--account-key', $accountKey, '--name', 'backups',
  '--permissions', 'rcwl', '--expiry', $expiry, '--https-only', '--output', 'tsv')
Apply 'backup-target' @"
apiVersion: v1
kind: Secret
metadata: { name: backup-target, namespace: $namespace }
stringData:
  RCLONE_CONFIG_TARGET_TYPE: azureblob
  RCLONE_CONFIG_TARGET_SAS_URL: "https://$account.blob.core.windows.net/backups?$sas"
  RCLONE_CONFIG_TARGET_NO_CHECK_CONTAINER: "true"
"@

# The public entry gets the name <NAME>.<region>.cloudapp.azure.com.
Run helm @('upgrade', '--install', 'traefik', 'oci://ghcr.io/traefik/helm/traefik', '--version', '43.3.1', '--namespace', 'traefik',
  '--create-namespace', '-f', 'service/deploy/azure/traefik-values.yaml',
  '--set', "service.annotations.service\.beta\.kubernetes\.io/azure-dns-label-name=$name", '--wait')

# cert-manager asks Let's Encrypt for the HTTPS certificate (HTTP-01 through the same entry).
Run helm @('upgrade', '--install', 'cert-manager', 'oci://quay.io/jetstack/charts/cert-manager', '--version', 'v1.21.4',
  '--namespace', 'cert-manager', '--create-namespace', '--set', 'crds.enabled=true', '--wait')
Apply 'ClusterIssuer' @"
apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: letsencrypt
spec:
  acme:
    server: https://acme-v02.api.letsencrypt.org/directory
    email: "$($env:ACME_EMAIL)"
    privateKeySecretRef: { name: letsencrypt-account }
    solvers:
      - http01:
          ingress:
            ingressClassName: traefik
"@

Apply 'ghcr' (Run kubectl @('-n', $namespace, 'create', 'secret', 'docker-registry', 'ghcr', '--docker-server=ghcr.io',
  "--docker-username=$($env:GHCR_USER)", "--docker-password=$($env:GHCR_TOKEN)", '--dry-run=client', '-o', 'yaml'))

foreach ($chart in @(Get-ChildItem service/*/chart -Directory) + (Get-Item service/deploy/helm/sensepath)) {
  Run helm @('dependency', 'update', $chart.FullName) | Out-Null
}

Run helm @('upgrade', '--install', 'sensepath', 'service/deploy/helm/sensepath', '--namespace', $namespace,
  '-f', 'service/deploy/helm/sensepath/values-azure.yaml',
  '--set-string', "global.imageTag=$tag",
  '--set', "ingress.host=$hostName",
  '--set-string', "identity.env.Auth__AdminEmails__0=$adminEmail",
  '--set', "identity.env.Site__Url=https://$hostName",
  '--set', "catalog.env.Storage__PublicUrl=https://$hostName",
  '--set', "billing.env.Payments__ResultUrl=https://$hostName/billing",
  '--set', "billing.env.Payments__CallbackUrl=https://$hostName/api/billing/payments/callback",
  '--wait', '--timeout', '20m')

# A running identity reads the mailbox only when it starts.
if ($mailChanged) { Run kubectl @('-n', $namespace, 'rollout', 'restart', 'deployment/identity') }

Write-Host ''
Write-Host "SensePath:     https://$hostName  (the certificate can take a few minutes)"
Write-Host "Backup now:    kubectl -n $namespace create job backup-now --from=cronjob/backup"
Write-Host "Save money:    az aks stop -g $resourceGroup -n $cluster   (az aks start ... to continue)"
