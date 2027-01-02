"""Who may ask: people who are signed in. The gateway checks that too."""

from collections.abc import Callable
from typing import Any

import jwt

CLOCKS_DIFFER_SECONDS = 60


class Tokens:
    """Access tokens of the identity service."""

    def __init__(self, key_of: Callable[[str], Any], issuer: str, audience: str) -> None:
        self._key_of = key_of
        self._issuer = issuer
        self._audience = audience

    @classmethod
    def signed_by(cls, jwks_url: str, issuer: str, audience: str) -> "Tokens":
        keys = jwt.PyJWKClient(jwks_url, timeout=5)
        return cls(lambda token: keys.get_signing_key_from_jwt(token).key, issuer, audience)

    def allow(self, header: str | None) -> bool:
        """Raises `ConnectionError` when the keys cannot be had: then nobody knows whose token it is."""
        scheme, _, token = (header or "").partition(" ")
        if scheme.lower() != "bearer":
            return False
        try:
            jwt.decode(
                token,
                self._key_of(token),
                algorithms=["RS256"],
                issuer=self._issuer,
                audience=self._audience,
                leeway=CLOCKS_DIFFER_SECONDS,
                options={"require": ["exp", "sub"]},
            )
        except jwt.PyJWKClientConnectionError as error:
            raise ConnectionError from error
        except jwt.PyJWTError:
            return False
        return True
