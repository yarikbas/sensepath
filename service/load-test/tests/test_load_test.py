import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

import pytest

from load_test import Answer, Site, percentile, problems, summary, table, visit


def answers(*seconds, path="/api/catalog/datasets", status=200):
    return [Answer(path, status, s) for s in seconds]


def test_percentile_takes_a_value_that_was_measured():
    assert percentile([0.4, 0.1, 0.3, 0.2], 50) == 0.2
    assert percentile([0.4, 0.1, 0.3, 0.2], 95) == 0.4
    assert percentile([0.7], 50) == 0.7


def test_summary_counts_answers_and_failures():
    row = summary(25, 10.0, answers(0.1, 0.2, 0.3) + answers(9.0, status=503))

    assert (row.people, row.answers, row.failed, row.per_second) == (25, 4, 1, 0.4)
    assert (row.median, row.slow, row.slowest) == (0.2, 9.0, 9.0)


def test_no_problems_when_everybody_is_answered_in_time():
    assert problems([summary(1, 10.0, answers(0.1)), summary(25, 10.0, answers(0.9))], people=25, seconds=1.0) == []


def test_a_failed_answer_is_a_problem():
    found = problems([summary(25, 10.0, answers(0.1) + answers(0.1, status=0))], people=25, seconds=1.0)

    assert found == ["25 people: 1 of 2 answers failed"]


def test_slow_answers_are_a_problem():
    assert problems([summary(25, 10.0, answers(1.4))], people=25, seconds=1.0) == [
        "25 people: 1 answer in 20 took 1.40 s or more, allowed 1.00 s"
    ]


def test_more_people_than_promised_may_wait():
    assert problems([summary(25, 10.0, answers(0.1)), summary(100, 10.0, answers(8.0))], people=25, seconds=1.0) == []


def test_a_promise_that_was_not_measured_is_a_problem():
    assert problems([summary(10, 10.0, answers(0.1))], people=25, seconds=1.0) == ["25 people were not measured"]


def test_the_table_shows_every_address_for_the_promised_people_and_for_the_most():
    quick, busy = answers(0.1), answers(0.2) + answers(3.0, path="/api/support/tickets")
    rows = [summary(n, 10.0, quick) for n in (10, 25, 100)]

    text = table(rows, {10: quick, 25: busy, 100: busy + answers(9.0)}, promise=25)

    assert "With 25 people" in text and "With 100 people" in text and "With 10 people" not in text
    assert text.count("| `/api/support/tickets` | 1 | 0 | 3000 ms |") == 2
    assert "| `/api/catalog/datasets` | 2 | 0 | 9000 ms |" in text


@pytest.fixture
def server():
    seen = []

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *_):
            pass

        def do_GET(self):
            seen.append((self.path, self.headers.get("Authorization")))
            body = json.dumps({"path": self.path}).encode()
            self.send_response(500 if "billing" in self.path else 200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    http = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    Thread(target=http.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{http.server_port}", seen
    http.shutdown()
    http.server_close()


def test_a_visit_opens_pages_as_the_person_and_measures_every_answer(server):
    address, seen = server

    got = visit(Site(address, "secret"), [["/"], ["/api/devices", "/api/billing/account"]], pause=lambda: None)

    assert seen == [("/", None), ("/api/devices", "Bearer secret"), ("/api/billing/account", "Bearer secret")]
    assert [(a.path, a.status) for a in got] == [("/", 200), ("/api/devices", 200), ("/api/billing/account", 500)]
    assert all(a.seconds > 0 for a in got)


def test_a_site_that_does_not_answer_is_a_failure_not_a_crash():
    got = visit(Site("http://127.0.0.1:9", "secret"), [["/api/devices"]], pause=lambda: None)

    assert [a.status for a in got] == [0]
