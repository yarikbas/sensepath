import sys
import threading
from pathlib import Path

import pytest

# helpers.py sits next to the tests.
sys.path.insert(0, str(Path(__file__).parent))


@pytest.fixture(autouse=True)
def no_waiting_for_the_next_picture(monkeypatch):
    from sensepath_runtime import runtime

    monkeypatch.setattr(runtime, "FRAME_SECONDS", 0.0)
    monkeypatch.setattr(runtime, "SLOW_SECONDS", 0.0, raising=False)


@pytest.fixture(scope="session", autouse=True)
def no_device_is_left_on():
    """It would go on looking during the tests after it, and without a pause where they replace ``time.sleep``."""
    yield
    left = [thread for thread in threading.enumerate() if thread.name in ("guide", "first-start")]
    for thread in left:
        thread.join(2)
    assert not [thread for thread in left if thread.is_alive()]


@pytest.fixture(autouse=True)
def turned_off_after_the_test(monkeypatch):
    """The program leaves its threads to the end of the process, which here comes only after all the tests."""
    from sensepath_runtime.first_start import FirstStart
    from sensepath_runtime.runtime import Runtime

    started: list[tuple[object, str]] = []

    def note(device: type, flag: str) -> None:
        start = device.start
        monkeypatch.setattr(device, "start", lambda self: started.append((self, flag)) or start(self))

    note(Runtime, "stopped")
    note(FirstStart, "_stopped")
    yield
    for device, flag in started:
        setattr(device, flag, True)
