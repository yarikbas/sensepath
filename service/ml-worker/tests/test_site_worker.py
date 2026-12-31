"""The worker on a connected computer: everything goes through the site over HTTP, no Kafka and no storage keys."""

import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

import pytest
from helpers import LABELS, jpeg, manifest_bytes

from sensepath_ml_worker.site_worker import KeyRefused, OwnerBlocked, SiteClient, SiteError, SiteWorker
from sensepath_ml_worker.trainers.fake import FakeTrainer

KEY = "secret-key"


class FakeSite:
    """The training service's /computer endpoints, with one job to give."""

    def __init__(self):
        self.job = {"id": "j1", "datasetId": "d1", "labels": LABELS, "epochs": 3}
        self.calls: list[tuple[str, str]] = []
        self.reports: list[tuple[str, dict]] = []
        self.files: dict[str, bytes] = {}
        self.active = True
        self.blocked = False  # the account is blocked on the site: refuse with 403 while set
        self.asked_state = threading.Event()
        self.broken = 0  # how many requests are answered with an error first
        self.error = 503
        site = self

        class Handler(BaseHTTPRequestHandler):
            def handle_any(self):
                body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
                status, answer = site.answer(self.command, self.path, self.headers.get("Authorization"), body)
                self.send_response(status)
                self.send_header("Content-Length", str(len(answer)))
                self.end_headers()
                self.wfile.write(answer)

            do_GET = do_POST = do_PUT = handle_any  # noqa: N815 - names required by BaseHTTPRequestHandler

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def answer(self, method, target, authorization, body):
        url = urlsplit(target)
        path = url.path.removeprefix("/api/training/computer")
        self.calls.append((method, path))
        if authorization != f"Computer {KEY}":
            return 401, b""
        if self.blocked:
            return 403, b""
        if self.broken > 0:
            self.broken -= 1
            return self.error, b""
        match method, path:
            case "POST", "/jobs/next":
                return (200, json.dumps(self.job).encode()) if self.job else (204, b"")
            case "GET", "/jobs/j1":
                self.asked_state.set()
                return 200, json.dumps({"active": self.active}).encode()
            case "GET", "/jobs/j1/manifest":
                return 200, manifest_bytes()
            case "GET", "/jobs/j1/photo":
                key = parse_qs(url.query)["key"][0]
                return (200, jpeg()) if key.startswith("datasets/d1/") else (404, b"")
            case "PUT", _ if path.startswith("/jobs/j1/files/"):
                self.files[path.rsplit("/", 1)[1]] = body
                return 204, b""
            case "POST", _:
                self.reports.append((path.removeprefix("/jobs/j1/"), json.loads(body)))
                if path.endswith(("succeeded", "failed")):
                    self.job = None
                return 204, b""
        return 404, b""


@pytest.fixture
def site():
    fake = FakeSite()
    yield fake
    fake.server.shutdown()


def worker(site, tmp_path, trainer=None, key=KEY):
    client = SiteClient(site.url, key, retry_wait=0.01, block_wait=0.05)
    return SiteWorker(client, trainer or FakeTrainer(), None, tmp_path, state_every=0.05)


def test_a_job_goes_from_the_site_and_back_as_a_model(site, tmp_path):
    assert worker(site, tmp_path).run_once() == "succeeded"

    assert [name for name, _ in site.reports] == ["progress", "progress", "progress", "succeeded"]
    assert site.reports[0][1].keys() == {"epoch", "epochs", "loss", "map50"}
    assert site.reports[-1][1]["metrics"].keys() == {"map50", "map50To95", "precision", "recall"}
    assert set(site.files) == {"model.onnx", "labels.json"}
    assert json.loads(site.files["labels.json"]) == LABELS
    assert worker(site, tmp_path).run_once() is None


def test_the_site_gets_the_counts_behind_the_metrics(site, tmp_path):
    assert worker(site, tmp_path).run_once() == "succeeded"

    evaluation = site.reports[-1][1]["evaluation"]
    assert evaluation.keys() == {"threshold", "photos", "map75", "classes", "curve", "confusions"}
    assert evaluation["classes"][0].keys() == {"label", "objects", "found", "named", "ap50"}
    assert evaluation["curve"][0].keys() == {"threshold", "found", "named"}


def test_a_cancel_on_the_site_stops_the_training(site, tmp_path):
    site.active = False

    class Slow(FakeTrainer):
        def train(self, dataset, epochs, work_dir, on_epoch):
            assert site.asked_state.wait(5)
            for _ in range(100):
                threading.Event().wait(0.05)
                super().train(dataset, 1, work_dir, on_epoch)

    assert worker(site, tmp_path, Slow()).run_once() == "cancelled"
    assert not site.files


def test_a_failed_training_tells_the_reason(site, tmp_path):
    class Broken(FakeTrainer):
        def train(self, *args):
            raise RuntimeError("no memory")

    assert worker(site, tmp_path, Broken()).run_once() == "failed"
    assert site.reports == [("failed", {"reason": "RuntimeError: no memory"})]


@pytest.mark.parametrize("error", [503, 429])
def test_a_short_outage_or_a_request_limit_does_not_ruin_the_training(site, tmp_path, error):
    site.error = error
    site.broken = 3

    assert worker(site, tmp_path).run_once() == "succeeded"


def test_a_wrong_or_disconnected_key_stops_the_program(site, tmp_path):
    with pytest.raises(KeyRefused):
        worker(site, tmp_path, key="old").run_forever(threading.Event())


def test_a_blocked_account_is_told_apart_from_a_bad_key(site, tmp_path):
    # The key is valid; the account is blocked. That is a temporary 403, not a key refusal.
    site.blocked = True
    with pytest.raises(OwnerBlocked):
        worker(site, tmp_path).run_once()


def test_a_blocked_account_waits_and_resumes_instead_of_stopping(site, tmp_path):
    site.blocked = True
    client = SiteClient(site.url, KEY, retry_wait=0.01)
    program = SiteWorker(client, FakeTrainer(), None, tmp_path, ask_every=0.02, state_every=0.05)
    stop = threading.Event()
    thread = threading.Thread(target=program.run_forever, args=(stop,))
    thread.start()
    thread.join(0.3)
    assert thread.is_alive()  # a block does not stop the program the way a refused key does
    assert not site.reports  # and nothing is trained while blocked

    site.blocked = False
    deadline = time.time() + 5
    while not any(name == "succeeded" for name, _ in site.reports) and time.time() < deadline:
        time.sleep(0.02)
    stop.set()
    thread.join(5)
    assert not thread.is_alive()
    assert any(name == "succeeded" for name, _ in site.reports)  # it resumed once unblocked


def test_a_block_during_a_training_does_not_cost_the_work(site, tmp_path):
    class Blocked(FakeTrainer):
        def train(self, dataset, epochs, work_dir, on_epoch):
            site.blocked = True
            threading.Timer(0.4, lambda: setattr(site, "blocked", False)).start()
            return super().train(dataset, epochs, work_dir, on_epoch)

    assert worker(site, tmp_path, Blocked()).run_once() == "succeeded"
    assert [name for name, _ in site.reports] == ["progress", "progress", "progress", "succeeded"]


@pytest.mark.parametrize("nonsense", [["job"], {"id": "j1"}, {"id": "j1", "datasetId": "d1", "labels": 5, "epochs": 3}])
def test_a_broken_answer_does_not_stop_the_program(site, tmp_path, nonsense):
    good, site.job = site.job, nonsense
    program = SiteWorker(SiteClient(site.url, KEY, retry_wait=0.01), FakeTrainer(0), None, tmp_path, ask_every=0.01)
    with pytest.raises(SiteError):
        program.run_once()

    stop = threading.Event()
    thread = threading.Thread(target=program.run_forever, args=(stop,))
    thread.start()
    time.sleep(0.1)
    site.job = good
    deadline = time.time() + 5
    while not any(name == "succeeded" for name, _ in site.reports) and time.time() < deadline:
        time.sleep(0.02)
    stop.set()
    thread.join(5)
    assert site.reports[-1][0] == "succeeded"


def test_a_broken_answer_about_the_job_does_not_end_the_watching(site, tmp_path):
    answers = iter([b"<html>", b"[]", b"{}", b'{"active": false}'])
    client = SiteClient(site.url, KEY, retry_wait=0.01)
    client.get = lambda path: next(answers)
    cancelled = threading.Event()

    SiteWorker(client, FakeTrainer(), None, tmp_path, state_every=0.01)._watch("j1", cancelled, threading.Event())

    assert cancelled.is_set()


def test_the_program_keeps_waiting_while_the_site_is_down(tmp_path):
    client = SiteClient("http://127.0.0.1:9", KEY, attempts=1, retry_wait=0.01)
    stop = threading.Event()
    program = SiteWorker(client, FakeTrainer(), None, tmp_path, ask_every=0.01)
    thread = threading.Thread(target=program.run_forever, args=(stop,))
    thread.start()
    thread.join(0.3)
    assert thread.is_alive()
    stop.set()
    thread.join(5)
    assert not thread.is_alive()


@pytest.mark.parametrize("url", ["http://sensepath.example.com", "http://192.168.1.20:8080", "ftp://x", "sensepath.example.com"])
def test_the_key_is_never_sent_unencrypted_over_a_network(url):
    with pytest.raises(ValueError, match="https"):
        SiteClient(url, KEY)


@pytest.mark.parametrize("url", ["https://sensepath.example.com/", "http://localhost:8080", "http://127.0.0.1:8080"])
def test_https_or_this_very_computer_is_fine(url):
    SiteClient(url, KEY)
