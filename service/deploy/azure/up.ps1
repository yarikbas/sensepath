# Windows version of up.sh: creates (or updates) SensePath on AKS and prints its address.
# Run from the repository root after `az login`. Needs: az (with bicep), kubectl, helm.
#
#   $env:GHCR_USER = '<github login>'; $env:GHCR_TOKEN = '<token with read:packages>'
#   $env:ACME_EMAIL = '<your email>'; ./service/deploy/azure/up.ps1
$ErrorActionPreference = 'Stop'

function Run($exe, [string[]]$arguments) {
  & $exe @arguments
  if ($LASTEXITCODE -ne 0) { throw "$exe $($arguments -join ' ') failed ($LASTEXITCODE)" }
}

foreach ($name in 'GHCR_USER', 'GHCR_TOKEN', 'ACME_EMAIL') {
  if (-not [Environment]::GetEnvironmentVariable($name)) { throw "Set `$env:$name first (see the header of this script)." }
}
$resourceGroup = if ($env:RESOURCE_GROUP) { $env:RESOURCE_GROUP } else { 'sensepath' }
$location = if ($env:LOCATION) { $env:LOCATION } else { 'westeurope' }
$cluster = if ($env:CLUSTER) { $env:CLUSTER } else { 'sensepath' }
$tag = if ($env:TAG) { $env:TAG } else { 'latest' }
$adminEmail = if ($env:ADMIN_EMAIL) { $env:ADMIN_EMAIL } else { $env:ACME_EMAIL }
$namespace = 'sensepath'
$state = 'service/deploy/azure/.name'
if ($env:NAME) { $name = $env:NAME } else {
  if (-not (Test-Path $state)) { 'sensepath-' + (-join ((48..57) + (97..102) | Get-Random -Count 6 | ForEach-Object { [char]$_ })) | Set-Content $state }
  $name = (Get-Content $state).Trim()
}
$hostName = "$name.$location.cloudapp.azure.com"
$labels = "http://$name-labels.$location.cloudapp.azure.com:8080"

Run az @('group', 'create', '--name', $resourceGroup, '--location', $location, '--output', 'none')
Run az @('deployment', 'group', 'create', '--resource-group', $resourceGroup, '--template-file', 'service/deploy/azure/main.bicep',
  '--parameters', "clusterName=$cluster", '--output', 'none')
Run az @('aks', 'get-credentials', '--resource-group', $resourceGroup, '--name', $cluster, '--overwrite-existing')

@"
apiVersion: approuting.kubernetes.azure.com/v1alpha1
kind: NginxIngressController
metadata:
  name: default
spec:
  ingressClassName: webapprouting.kubernetes.azure.com
  controllerNamePrefix: nginx
  loadBalancerAnnotations:
    service.beta.kubernetes.io/azure-dns-label-name: "$name"
"@ | kubectl apply -f -
if ($LASTEXITCODE -ne 0) { throw 'kubectl apply NginxIngressController failed' }

Run helm @('repo', 'add', 'jetstack', 'https://charts.jetstack.io', '--force-update')
Run helm @('upgrade', '--install', 'cert-manager', 'jetstack/cert-manager', '--namespace', 'cert-manager', '--create-namespace',
  '--version', 'v1.17.2', '--set', 'crds.enabled=true', '--wait')
@"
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
            ingressClassName: webapprouting.kubernetes.azure.com
"@ | kubectl apply -f -
if ($LASTEXITCODE -ne 0) { throw 'kubectl apply ClusterIssuer failed' }

kubectl create namespace $namespace --dry-run=client -o yaml | kubectl apply -f -
kubectl -n $namespace create secret docker-registry ghcr --docker-server=ghcr.io `
  --docker-username=$env:GHCR_USER --docker-password=$env:GHCR_TOKEN --dry-run=client -o yaml | kubectl apply -f -

foreach ($chart in (Get-ChildItem service/*/chart -Directory) + (Get-Item service/deploy/helm/sensepath)) {
  Run helm @('dependency', 'update', $chart.FullName)
}

$arguments = @('upgrade', '--install', 'sensepath', 'service/deploy/helm/sensepath', '--namespace', $namespace,
  '-f', 'service/deploy/helm/sensepath/values-azure.yaml')
foreach ($svc in 'identity', 'catalog', 'training', 'media', 'devices', 'billing', 'support', 'ml-worker', 'packager', 'gateway', 'web') {
  $arguments += @('--set-string', "$svc.image.tag=$tag")
}
$arguments += @(
  '--set', 'ingress.className=webapprouting.kubernetes.azure.com',
  '--set', "ingress.host=$hostName",
  '--set', "labelStudio.publicUrl=$labels",
  '--set', "labelStudio.serviceAnnotations.service\.beta\.kubernetes\.io/azure-dns-label-name=$name-labels",
  '--set', "identity.env.Auth__ConfirmEmailUrl=https://$hostName/confirm-email",
  '--set', "catalog.env.Storage__PublicUrl=https://$hostName",
  '--set', "catalog.env.LabelStudio__PublicUrl=$labels",
  '--set', "billing.env.Payments__ResultUrl=https://$hostName/billing",
  '--set-string', "identity.env.Auth__AdminEmails__0=$adminEmail",
  '--set', "billing.env.Payments__CallbackUrl=https://$hostName/api/billing/payments/callback",
  '--wait', '--timeout', '20m')
Run helm $arguments

Write-Host ''
Write-Host "SensePath:     https://$hostName  (the certificate can take a few minutes)"
Write-Host "Label Studio:  $labels"
Write-Host "Letters:       kubectl -n $namespace port-forward svc/mailpit 8025   -> http://localhost:8025"
Write-Host "Grafana:       kubectl -n $namespace port-forward svc/lgtm 3000      -> http://localhost:3000"
Write-Host "Save money:    az aks stop -g $resourceGroup -n $cluster   (az aks start ... to continue)"
