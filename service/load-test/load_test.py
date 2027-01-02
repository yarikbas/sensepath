"""How many people the site can serve at once.

Signs up people, then lets more and more of them walk through the site together, and writes a table with the number of
answers, the failures and the waiting times. It only reads: nothing but the accounts themselves stays behind.
Ends with an error when the promised number of people did not get their answers in time.
"""

import argparse
import http.client
import json
import math
import random
import sys
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote, urlsplit

TIMEOUT = 30
# What the site asks for when a person opens these pages one after another.
PAGES = [
    ["/", "/api/identity/users/me"],
    ["/api/catalog/datasets", "/api/catalog/classes"],
    ["/api/catalog/starter", "/api/catalog/starter/photos"],
    ["/api/training/datasets", "/api/training/jobs", "/api/training/models"],
    ["/api/devices/devices", "/api/devices/config", "/api/devices/models", "/api/devices/personal-items"],
    ["/api/billing/account", "/api/billing/payments"],
    ["/api/support/tickets"],
]


@dataclass(frozen=True)
class Answer:
    path: str
    status: int  # 0: no answer at all
    seconds: float


@dataclass(frozen=True)
class Row:
    people: int
    answers: int
    failed: int
    per_second: float
    median: float
    slow: float  # one answer in twenty takes this long or longer
    slowest: float


def percentile(values: list[float], percent: float) -> float:
    ordered = sorted(values)
    return ordered[max(0, math.ceil(len(ordered) * percent / 100) - 1)]


def summary(people: int, seconds: float, answers: list[Answer]) -> Row:
    times = [a.seconds for a in answers]
    return Row(
        people=people,
        answers=len(answers),
        failed=sum(a.status != 200 for a in answers),
        per_second=len(answers) / seconds,
        median=percentile(times, 50),
        slow=percentile(times, 95),
        slowest=max(times),
    )


def problems(rows: list[Row], people: int, seconds: float) -> list[str]:
    """What breaks the promise "up to so many people wait no longer than this". More people may wait."""
    found = [] if any(row.people == people for row in rows) else [f"{people} people were not measured"]
    for row in rows:
        if row.people > people:
            continue
        if row.failed:
            found.append(f"{row.people} people: {row.failed} of {row.answers} answers failed")
        if row.slow > seconds:
            found.append(f"{row.people} people: 1 answer in 20 took {row.slow:.2f} s or more, allowed {seconds:.2f} s")
    return found


class Site:
    """The site as one signed-in person's browser sees it, over a connection that stays open."""

    def __init__(self, address: str, token: str | None = None):
        self._host = urlsplit(address).netloc
        self._token = token
        self._connection: http.client.HTTPConnection | None = None

    def ask(self, method: str, path: str, body: object = None) -> tuple[int, bytes]:
        headers = {"Content-Type": "application/json"} if body is not None else {}
        if self._token and path.startswith("/api/"):
            headers["Authorization"] = f"Bearer {self._token}"
        self._connection = self._connection or http.client.HTTPConnection(self._host, timeout=TIMEOUT)
        try:
            self._connection.request(method, path, None if body is None else json.dumps(body), headers)
            answer = self._connection.getresponse()
            return answer.status, answer.read()
        except (OSError, http.client.HTTPException):
            self.close()
            return 0, b""

    def close(self) -> None:
        if self._connection:
            self._connection.close()
        self._connection = None


def visit(site: Site, pages: list[list[str]], pause: Callable[[], None]) -> list[Answer]:
    answers = []
    for page in pages:
        for path in page:
            start = time.perf_counter()
            status, _ = site.ask("GET", path)
            answers.append(Answer(path, status, time.perf_counter() - start))
        pause()
    return answers


def sign_up(address: str, letters: str, name: str) -> str:
    """A new person with the roles of a user and a helper; gives their access token."""
    site, email, password = Site(address), f"load-{name}-{random.randrange(10**9)}@example.com", "Load-test1"

    def must(method: str, path: str, body: object, on: Site = site) -> dict:
        status, answer = on.ask(method, path, body)
        if not 200 <= status < 300:
            raise SystemExit(f"{method} {path} answered {status}: {answer[:200]!r}")
        return json.loads(answer) if answer else {}

    code = must(
        "POST",
        "/api/identity/auth/register",
        {
            "email": email,
            "displayName": name,
            "password": password,
            "preferredLanguage": "uk",
        },
    )
    words = _words_from_letter(Site(letters), email)
    tokens = must("POST", "/api/identity/auth/code/confirm", {"codeId": code["codeId"], "code": words})
    person = Site(address, tokens["accessToken"])
    must("PUT", "/api/identity/users/me/roles", {"roles": ["user", "helper"]}, person)
    # The new role is in the next token.
    renewed = must("POST", "/api/identity/auth/refresh", {"refreshToken": tokens["refreshToken"]})
    site.close()
    person.close()
    return renewed["accessToken"]


def _words_from_letter(letters: Site, email: str) -> str:
    for _ in range(60):
        status, answer = letters.ask("GET", f"/api/v1/search?query={quote('to:' + email)}")
        if status == 200 and (found := json.loads(answer)["messages"]):
            letters.close()
            return found[0]["Subject"].rsplit(": ", 1)[-1]
        time.sleep(1)
    raise SystemExit(f"no letter for {email}")


def walk_together(address: str, tokens: list[str], seconds: float) -> list[Answer]:
    """Everybody opens page after page, looks at each for one to three seconds and starts again until the time is up."""
    end = time.monotonic() + seconds

    def person(token: str) -> list[Answer]:
        site, answers = Site(address, token), []
        time.sleep(random.uniform(0, 2))  # people do not come in the same moment
        while time.monotonic() < end:
            for page in PAGES:
                answers += visit(site, [page], pause=lambda: time.sleep(random.uniform(1, 3)))
                if time.monotonic() >= end:
                    break
        site.close()
        return answers

    with ThreadPoolExecutor(len(tokens)) as together:
        return [a for answers in together.map(person, tokens) for a in answers]


def table(rows: list[Row], answers: dict[int, list[Answer]], promise: int) -> str:
    """All groups together, then every address for the promised number of people and for the largest group."""
    lines = [
        "| People at once | Answers | Failed | Answers a second | Half within | 19 of 20 within | Slowest |",
        "|---:|---:|---:|---:|---:|---:|---:|",
    ]
    lines += [
        f"| {r.people} | {r.answers} | {r.failed} | {r.per_second:.1f} "
        f"| {r.median * 1000:.0f} ms | {r.slow * 1000:.0f} ms | {r.slowest * 1000:.0f} ms |"
        for r in rows
    ]
    for people in sorted({promise, max(answers)} & set(answers)):
        lines += ["", f"With {people} people:", "", "| Address | Answers | Failed | 19 of 20 within |"]
        lines += ["|---|---:|---:|---:|"]
        for path in dict.fromkeys(path for page in PAGES for path in page):
            if own := [a for a in answers[people] if a.path == path]:
                row = summary(people, 1, own)
                lines.append(f"| `{path}` | {row.answers} | {row.failed} | {row.slow * 1000:.0f} ms |")
    return "\n".join(lines) + "\n"


def main() -> int:
    options = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    options.add_argument("--web", default="http://localhost:8080")
    options.add_argument("--mailpit", default="http://localhost:8025")
    options.add_argument("--people", type=int, nargs="+", default=[1, 10, 25, 50, 100])
    options.add_argument("--seconds", type=float, default=60, help="how long each number of people walks")
    options.add_argument("--promise", type=int, default=25, help="up to so many people must not wait")
    options.add_argument("--within", type=float, default=1.0, help="19 of 20 answers must come in so many seconds")
    options.add_argument("--table", type=Path, help="also write the table to this file")
    args = options.parse_args()

    with ThreadPoolExecutor(5) as together:
        tokens = list(together.map(lambda n: sign_up(args.web, args.mailpit, str(n)), range(max(args.people))))
    print(f"{len(tokens)} people signed up", flush=True)
    rows, answers = [], {}
    for people in sorted(args.people):
        start = time.monotonic()
        answers[people] = walk_together(args.web, tokens[:people], args.seconds)
        rows.append(summary(people, time.monotonic() - start, answers[people]))
        print(rows[-1], flush=True)
    result = table(rows, answers, args.promise)
    print(result)
    if args.table:
        args.table.write_text(result, encoding="utf-8")
    found = problems(rows, args.promise, args.within)
    print("\n".join(found) or f"{args.promise} people at once are served in time")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
