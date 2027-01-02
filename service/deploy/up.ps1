# Starts the whole SensePath service on a local kind cluster without Tilt (Windows PowerShell).
# Usage: .\service\deploy\up.ps1          (from the repository root)
# Needs: Docker Desktop, kind, kubectl, helm (winget install Kubernetes.kind Kubernetes.kubectl Helm.Helm).
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..\..')

$cluster = 'sensepath'
$namespace = 'sensepath'

function Run([string]$exe, [string[]]$arguments) {
  & $exe @arguments
  if ($LASTEXITCODE -ne 0) { throw "$exe $($arguments -join ' ') failed" }
}

if (-not ((kind get clusters) -contains $cluster)) {
  Run kind @('create', 'cluster', '--config', 'service/deploy/kind/cluster.yaml')
}

# identity, catalog, training, devices, billing, support, media, ml-worker and packager are built from service/ because they also need building-blocks and contracts.
Run docker @('build', '-t', 'sensepath-identity:dev', '-f', 'service/identity/Dockerfile', 'service')
Run docker @('build', '-t', 'sensepath-catalog:dev', '-f', 'service/catalog/Dockerfile', 'service')
Run docker @('build', '-t', 'sensepath-training:dev', '-f', 'service/training/Dockerfile', 'service')
Run docker @('build', '-t', 'sensepath-devices:dev', '-f', 'service/devices/Dockerfile', 'service')
Run docker @('build', '-t', 'sensepath-billing:dev', '-f', 'service/billing/Dockerfile', 'service')
Run docker @('build', '-t', 'sensepath-support:dev', '-f', 'service/support/Dockerfile', 'service')
Run docker @('build', '-t', 'sensepath-media:dev', '-f', 'service/media/Dockerfile', 'service')
Run docker @('build', '-t', 'sensepath-ml-worker:dev', '-f', 'service/ml-worker/Dockerfile', 'service')
Run docker @('build', '-t', 'sensepath-packager:dev', '-f', 'service/packager/Dockerfile', 'service')
Run docker @('build', '-t', 'sensepath-speech:dev', 'service/speech')
Run docker @('build', '-t', 'sensepath-gateway:dev', 'service/gateway')
Run docker @('build', '-t', 'sensepath-web:dev', 'service/web')
foreach ($svc in 'identity', 'catalog', 'training', 'devices', 'billing', 'support', 'media', 'ml-worker', 'packager', 'speech', 'gateway', 'web') {
  Run kind @('load', 'docker-image', "sensepath-${svc}:dev", '--name', $cluster)
}

foreach ($chart in 'service/identity/chart', 'service/catalog/chart', 'service/training/chart', 'service/devices/chart', 'service/billing/chart', 'service/support/chart', 'service/media/chart', 'service/ml-worker/chart', 'service/packager/chart', 'service/speech/chart', 'service/gateway/chart', 'service/web/chart', 'service/deploy/helm/sensepath') {
  Run helm @('dependency', 'update', $chart)
}

helm status sensepath -n $namespace *> $null
$installed = ($LASTEXITCODE -eq 0)

Run helm @('upgrade', '--install', 'sensepath', 'service/deploy/helm/sensepath',
  '--namespace', $namespace, '--create-namespace', '--wait', '--timeout', '10m')

if ($installed) {
  # Pods keep the same image tag (dev); restart them so freshly built images are picked up.
  Run kubectl @('-n', $namespace, 'rollout', 'restart', 'deployment', 'identity', 'catalog', 'training', 'devices', 'billing', 'support', 'media', 'ml-worker', 'packager', 'speech', 'gateway', 'web')
  Run kubectl @('-n', $namespace, 'rollout', 'status', 'deployment', 'identity', 'catalog', 'training', 'devices', 'billing', 'support', 'media', 'ml-worker', 'packager', 'speech', 'gateway', 'web', '--timeout', '5m')
}

Write-Host ''
Write-Host 'SensePath:  http://localhost:8080'
Write-Host 'Mailpit:    http://localhost:8025'
Write-Host 'Grafana:    http://localhost:3000'
