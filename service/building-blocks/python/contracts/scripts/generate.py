"""Regenerates src/sensepath from service/contracts/proto.

Run after changing a .proto file:  uv run python scripts/generate.py
CI runs it too and fails if the committed code is out of date.
"""

import shutil
import sys
from importlib.resources import files
from pathlib import Path

from grpc_tools import protoc

ROOT = Path(__file__).resolve().parents[1]
PROTO_DIR = ROOT.parents[2] / "contracts" / "proto"
OUT_DIR = ROOT / "src"


def main() -> int:
    shutil.rmtree(OUT_DIR / "sensepath", ignore_errors=True)
    OUT_DIR.mkdir(exist_ok=True)
    protos = sorted(str(p.relative_to(PROTO_DIR)) for p in PROTO_DIR.rglob("*.proto"))
    well_known = str(files("grpc_tools") / "_proto")
    code = protoc.main(
        [
            "protoc",
            f"-I{PROTO_DIR}",
            f"-I{well_known}",
            f"--python_out={OUT_DIR}",
            f"--pyi_out={OUT_DIR}",
            f"--grpc_python_out={OUT_DIR}",
            *protos,
        ]
    )
    if code != 0:
        return code
    # Remove empty gRPC stubs for files that declare no services.
    for stub in (OUT_DIR / "sensepath").rglob("*_pb2_grpc.py"):
        if "Stub" not in stub.read_text(encoding="utf-8"):
            stub.unlink()
    (OUT_DIR / "sensepath" / "py.typed").touch()
    return 0


if __name__ == "__main__":
    sys.exit(main())
