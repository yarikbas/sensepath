#!/usr/bin/env bash
# Makes this computer train models for a SensePath site (Linux, macOS; on Windows use connect.ps1).
#
# The site shows the first command, with the key, in Settings -> Where to train -> Connect a computer:
#   service/ml-worker/connect.sh https://sensepath.example.com KEY [auto|cuda|cpu]
# Later the same without arguments is enough. Ctrl+C stops.
set -euo pipefail

weights_url=https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_tiny.pth
weights_hash=9de513de589ac98bb92d3bca53b5af7b9acfa9b0bacb831f7999d0f7afaee8f0

# The key stays in the user's home, outside the repository, readable only by the user.
data="${XDG_DATA_HOME:-$HOME/.local/share}/sensepath-worker"
settings="$data/settings"
mkdir -p "$data"
if [ $# -ge 2 ]; then
  (umask 077 && printf '%s\n' "$1" "$2" "${3:-auto}" > "$settings")
fi
[ -f "$settings" ] || { echo "First run: copy the command with the address and the key from the settings page of the site." >&2; exit 1; }
{ read -r site; read -r key; read -r device; } < "$settings"
command -v uv > /dev/null || { echo "uv is missing: https://docs.astral.sh/uv/getting-started/installation/" >&2; exit 1; }

cd "$(dirname "$0")"
sync=(uv sync --locked --no-dev --python 3.13 --extra train --extra oak)
if [ "$device" != cpu ] && command -v nvidia-smi > /dev/null; then
  # CUDA 12.6 builds still support Pascal cards (GTX 10xx); the PyPI ones do not.
  "${sync[@]}" --inexact --no-install-package torch --no-install-package torchvision
  uv pip install --index-url https://download.pytorch.org/whl/cu126 torch==2.14.0+cu126 torchvision==0.29.0+cu126
else
  "${sync[@]}"
fi

# Weights trained on everyday photos: far better results on small datasets than starting from nothing.
weights="$data/yolox_tiny.pth"
check() { echo "$weights_hash  $weights" | { sha256sum -c - 2> /dev/null || shasum -a 256 -c -; } > /dev/null 2>&1; }
check || { curl -fsSL "$weights_url" -o "$weights" && check; } || { echo "Could not get $weights_url" >&2; exit 1; }

export Site__Url="$site" Site__Key="$key" Worker__Device="$device" Worker__PretrainedWeights="$weights"
exec uv run --no-sync ml-worker
