import sys
from pathlib import Path

import pytest

# helpers.py sits next to the tests.
sys.path.insert(0, str(Path(__file__).parent))


@pytest.fixture(autouse=True)
def no_waiting_for_the_next_picture(monkeypatch):
    from sensepath_runtime import runtime

    monkeypatch.setattr(runtime, "FRAME_SECONDS", 0.0)
    monkeypatch.setattr(runtime, "SLOW_SECONDS", 0.0, raising=False)
