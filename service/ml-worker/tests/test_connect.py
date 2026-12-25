"""connect.sh on a computer with an NVIDIA card. The real uv checks the installation, nothing is downloaded or trained."""

import os
import shutil
import subprocess
from pathlib import Path

import pytest

WORKER = Path(__file__).parents[1]

FAKE_UV = """#!/usr/bin/env bash
echo "$*" >> "$CALLS"
if [ "$1" = sync ]; then exec "$REAL_UV" "$@" --dry-run; fi
"""


@pytest.mark.skipif(os.name == "nt" or not shutil.which("uv"), reason="needs bash and uv")
def test_a_computer_with_a_gpu_gets_the_cuda_build(tmp_path: Path) -> None:
    programs = tmp_path / "bin"
    programs.mkdir()
    for name, text in {
        "uv": FAKE_UV,
        "nvidia-smi": "#!/bin/sh\n",
        "curl": "#!/bin/sh\nexit 1\n",  # stops before the training: no weights
    }.items():
        (programs / name).write_text(text)
        (programs / name).chmod(0o755)
    calls = tmp_path / "calls"
    env = os.environ | {
        "PATH": f"{programs}:{os.environ['PATH']}",
        "REAL_UV": shutil.which("uv") or "",
        "CALLS": str(calls),
        "XDG_DATA_HOME": str(tmp_path / "data"),
        "UV_PROJECT_ENVIRONMENT": str(tmp_path / "venv"),
    }

    run = subprocess.run(
        [WORKER / "connect.sh", "https://site.example", "key"], env=env, capture_output=True, text=True, check=False
    )

    assert "Could not get" in run.stderr, run.stderr
    sync, torch = calls.read_text().splitlines()
    assert sync.startswith("sync --locked")
    assert "torch==2.14.0+cu126" in torch
