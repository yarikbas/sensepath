"""Entry point: ``speech`` (or ``python -m sensepath_speech.main``)."""

import logging
import os
from pathlib import Path

import uvicorn

from .app import create_app
from .auth import Tokens
from .voice import HolosSpeaker


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    folder = Path(os.environ.get("Speech__Model", "/models"))
    threads = int(os.environ.get("Speech__Threads", "2"))
    tokens = Tokens.signed_by(
        os.environ.get("Jwt__JwksUrl", "http://identity:8080/.well-known/jwks.json"),
        os.environ.get("Jwt__Issuer", "sensepath-identity"),
        os.environ.get("Jwt__Audience", "sensepath"),
    )
    app = create_app(lambda: HolosSpeaker(folder, threads), tokens)
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8080")), access_log=False, log_config=None)


if __name__ == "__main__":
    main()
