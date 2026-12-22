"""``sensepath-agent``: pair, sync, watch, import a zip, show status.

    sensepath-agent pair 123456 --name "Окуляри"
    sensepath-agent sync                  # once
    sensepath-agent watch --every 300     # keep checking
    sensepath-agent import E:/sensepath-hroshi-v3.zip
    sensepath-agent status

Settings: --home (or SENSEPATH_HOME, default ~/.sensepath), --service (or SENSEPATH_SERVICE,
default http://localhost:8080/api/devices).
"""

from __future__ import annotations

import argparse
import logging
import os
import socket
import threading
from collections.abc import Callable, Sequence
from pathlib import Path

from .agent import Agent, Failed, Installed, NothingNew, NotPaired, SyncResult
from .api import HttpServiceApi, ServiceApi, ServiceError
from .store import AgentStore

DEFAULT_SERVICE = "http://localhost:8080/api/devices"

EXIT_OK, EXIT_FAILED, EXIT_NOT_PAIRED = 0, 1, 2


def main(argv: Sequence[str] | None = None, api_factory: Callable[[str], ServiceApi] = HttpServiceApi) -> int:
    parser = argparse.ArgumentParser(prog="sensepath-agent", description="SensePath device agent")
    parser.add_argument("--home", default=os.environ.get("SENSEPATH_HOME", str(Path.home() / ".sensepath")))
    parser.add_argument("--service", default=os.environ.get("SENSEPATH_SERVICE", DEFAULT_SERVICE))
    commands = parser.add_subparsers(dest="command", required=True)
    pair = commands.add_parser("pair", help="pair with the 6-digit code from the website")
    pair.add_argument("code")
    pair.add_argument("--name", default=socket.gethostname())
    commands.add_parser("sync", help="install the newest package once")
    watch = commands.add_parser("watch", help="check for new packages until stopped")
    watch.add_argument("--every", type=int, default=300, help="seconds between checks")
    imp = commands.add_parser("import", help="install a package zip from a USB stick or cable")
    imp.add_argument("file", type=Path)
    imp.add_argument("--older", action="store_true", help="install it even if the current package is newer")
    commands.add_parser("status", help="show pairing and the current package")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    agent = Agent(AgentStore(Path(args.home)), api_factory(args.service))
    try:
        if args.command == "pair":
            device_id = agent.pair(args.code.replace(" ", ""), args.name)
            print(f"Paired as device {device_id}")
            return EXIT_OK
        if args.command == "sync":
            return _report(agent.sync())
        if args.command == "watch":
            return _watch(agent, args.every)
        if args.command == "import":
            return _report(agent.import_file(args.file, args.older))
        return _status(agent)
    except ServiceError as error:
        print(f"Service error: {error}")
        return EXIT_FAILED


def _report(result: SyncResult) -> int:
    match result:
        case Installed(package_id):
            print(f"Installed package {package_id}")
            return EXIT_OK
        case NothingNew():
            print("No new package")
            return EXIT_OK
        case NotPaired():
            print("Not paired yet: get a code on the website (Devices page) and run `sensepath-agent pair CODE`")
            return EXIT_NOT_PAIRED
        case Failed(reason):
            print(f"Package refused: {reason}")
            return EXIT_FAILED
    return EXIT_FAILED


def _watch(agent: Agent, every: int) -> int:
    stop = threading.Event()
    while not stop.is_set():
        try:
            if isinstance(agent.sync(), NotPaired):
                return _report(NotPaired())
        except ServiceError as error:
            # Offline is normal for a wearable: keep the current package and try later.
            logging.getLogger(__name__).info("no update now (%s); will retry", error)
        except Exception:
            # A full disk or a damaged file today must not end the updates forever.
            logging.getLogger(__name__).exception("check failed; will retry")
        try:
            stop.wait(every)
        except KeyboardInterrupt:
            break
    return EXIT_OK


def _status(agent: Agent) -> int:
    pairing = agent.store.pairing()
    print(f"Device: {pairing.device_id if pairing else 'not paired'}")
    print(f"Trusted keys: {', '.join(agent.store.trusted_keys()) or 'none'}")
    current = agent.store.current()
    if current:
        print(
            f"Current package: {current.package_id} (model v{current.model_version}, "
            f"settings v{current.config_version}, installed {current.installed_at})"
        )
    else:
        print("Current package: none")
    return EXIT_OK


if __name__ == "__main__":
    raise SystemExit(main())
