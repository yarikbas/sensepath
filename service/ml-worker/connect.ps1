<#
Makes this computer train models for a SensePath site.

The site shows the first command, with the key, in Settings -> Where to train -> Connect a computer:
  .\service\ml-worker\connect.ps1 -Site https://sensepath.example.com -Key ...
Later the same without parameters is enough. Keep the window open; Ctrl+C stops.

-Device cpu trains on the processor even when there is an NVIDIA card.
#>
param(
  [string]$Site,
  [string]$Key,
  [ValidateSet('auto', 'cuda', 'cpu')][string]$Device = 'auto'
)
$ErrorActionPreference = 'Stop'
$weightsUrl = 'https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_tiny.pth'
$weightsHash = '9de513de589ac98bb92d3bca53b5af7b9acfa9b0bacb831f7999d0f7afaee8f0'

function Run($command, $arguments) {
  & $command @arguments
  if ($LASTEXITCODE -ne 0) { throw "$command failed with code $LASTEXITCODE" }
}

# The key stays in the user's profile, outside the repository.
$data = Join-Path $env:LOCALAPPDATA 'SensePath\worker'
$settingsFile = Join-Path $data 'settings.json'
New-Item -ItemType Directory -Force $data | Out-Null
if ($Site -and $Key) {
  @{ Site = $Site; Key = $Key; Device = $Device } | ConvertTo-Json | Set-Content -Encoding utf8 $settingsFile
}
if (-not (Test-Path $settingsFile)) { throw 'First run: copy the command with -Site and -Key from the settings page of the site.' }
$settings = Get-Content -Raw -Encoding utf8 $settingsFile | ConvertFrom-Json

if (-not (Get-Command uv -ErrorAction SilentlyContinue)) { throw 'uv is missing. Run: winget install astral-sh.uv   and open a new terminal.' }

Push-Location $PSScriptRoot
try {
  $gpu = $settings.Device -ne 'cpu' -and (Get-Command nvidia-smi -ErrorAction SilentlyContinue)
  $sync = 'sync', '--locked', '--no-dev', '--python', '3.13', '--extra', 'train', '--extra', 'oak'
  if ($gpu) {
    # PyPI has only the CPU build for Windows. CUDA 12.6 builds still support Pascal cards (GTX 10xx).
    Run uv ($sync + '--inexact', '--no-install-package', 'torch', '--no-install-package', 'torchvision')
    Run uv @('pip', 'install', '--index-url', 'https://download.pytorch.org/whl/cu126', 'torch==2.14.0+cu126', 'torchvision==0.29.0+cu126')
  } else {
    Run uv $sync
  }

  # Weights trained on everyday photos: far better results on small datasets than starting from nothing.
  $weights = Join-Path $data 'yolox_tiny.pth'
  if (-not (Test-Path $weights) -or (Get-FileHash $weights).Hash -ne $weightsHash) {
    Invoke-WebRequest -UseBasicParsing $weightsUrl -OutFile $weights
    if ((Get-FileHash $weights).Hash -ne $weightsHash) { throw "Unexpected content of $weightsUrl" }
  }

  $env:Site__Url = $settings.Site
  $env:Site__Key = $settings.Key
  $env:Worker__Device = $settings.Device
  $env:Worker__PretrainedWeights = $weights
  Run uv @('run', '--no-sync', 'ml-worker')
} finally {
  Pop-Location
}
