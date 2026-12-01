# sensepath-contracts (Python)

Python classes generated from [`service/contracts/proto`](../../../contracts/proto), used by the Python services (training, device agent).

```bash
uv sync
uv run python scripts/generate.py   # after changing a .proto file
uv run pytest
```

The generated code in `src/sensepath` is committed so services can depend on this package by path
without installing protoc. CI regenerates it and fails if the committed code is stale.

```python
from sensepath.common.v1.envelope_pb2 import EventEnvelope
from sensepath.identity.v1.events_pb2 import UserRegistered
```
