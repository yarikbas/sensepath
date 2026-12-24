"""Leads the person to the thing they asked for: says how its direction changes, that it is lost, that it is there.

It speaks only when something has changed. Whoever walks needs their ears for the street.
"""

from __future__ import annotations

from dataclasses import dataclass

from .package import Settings
from .ports import Detection
from .speech_text import Phrases, choose

#: The person needs time to hear one thing and turn before the next.
GAP_SECONDS = 2.0
#: A thing that a shaking hand or one bad picture hides is not lost yet.
LOST_SECONDS = 3.0
#: How long the device looks for something that is not in view.
SEARCH_SECONDS = 30.0
#: A thing that does not move for so long is not being walked to.
STILL_SECONDS = 60.0
#: From here the thing is within reach.
NEAR_METERS = 0.6
#: A new direction is told only when the thing is this far inside it, otherwise it changes back and forth at the border.
BORDER = 0.04


@dataclass(frozen=True)
class Search:
    """What was asked for: see ``Phrases.find``."""

    label: str
    own: tuple[str, ...] = ()
    asked_for_own: bool = False

    @property
    def owner_unknown(self) -> bool:
        """The person asked for "my" thing, but there are no photos to tell it by."""
        return self.asked_for_own and not self.own


class Guide:
    def __init__(self, search: Search, seen: Detection | None, phrases: Phrases, settings: Settings, now: float) -> None:
        """``seen``: the thing in the first answer, or None when that answer was that it is not in view."""
        self.search = search
        self._phrases = phrases
        self._settings = settings
        self._seen = seen
        self._told = seen
        self._told_at = now
        self._seen_at = now
        #: Since when the person knows that the thing is not in view.
        self._missing_since = None if seen else now
        # To a thing that may be somebody else's nobody is led; that it is in view is all that can be said.
        self.over = seen is not None and (_is_near(seen) or search.owner_unknown)

    @property
    def told(self) -> Detection | None:
        """The thing the last sentence was about."""
        return self._told

    def update(self, found: list[Detection], now: float, may_speak: bool) -> str | None:
        """What to say now, if anything. ``may_speak``: the last sentence has been heard to the end."""
        seen = choose(self.search.label, found, self._settings.threshold, self.search.own)
        if seen:
            self._seen, self._seen_at = seen, now
        if not may_speak or now - self._told_at < GAP_SECONDS:
            return None
        said = self._news(seen, now) if seen else self._absence(now)
        if said:
            self._told, self._told_at = seen, now
        return said

    def _news(self, seen: Detection, now: float) -> str | None:
        if _is_near(seen) and not self.search.owner_unknown:
            self.over = True
            return self._phrases.near(seen, self._settings)
        if self._missing_since is not None:
            self._missing_since = None
            self.over = self.search.owner_unknown
            return self._phrases.find(self.search.label, [seen], self._settings, self.search.own, self.search.asked_for_own)
        assert self._told is not None
        if self._turned(self._told, seen) or _came_closer_or_went_away(self._told, seen):
            return self._phrases.where(seen, self._settings)
        self.over = now - self._told_at > STILL_SECONDS
        return None

    def _absence(self, now: float) -> str | None:
        if self._missing_since is not None:
            if now - self._missing_since < SEARCH_SECONDS:
                return None
            self.over = True
            return self._phrases.text("givesUp")
        if now - self._seen_at < LOST_SECONDS:
            return None
        self._missing_since = now
        assert self._seen is not None
        return self._phrases.lost(self.search.label, self.search.own, self._seen, self._settings)

    def _turned(self, told: Detection, seen: Detection) -> bool:
        def side(x: float) -> str:
            return self._phrases.direction(x, self._settings.direction)

        back = -BORDER if seen.x > told.x else BORDER
        return side(told.x) not in (side(seen.x), side(seen.x + back))


def _is_near(thing: Detection) -> bool:
    return thing.distance_m is not None and thing.distance_m <= NEAR_METERS


def _came_closer_or_went_away(told: Detection, seen: Detection) -> bool:
    if seen.distance_m is None:
        return False
    # Half a metre is the step in which distances are told.
    return told.distance_m is None or abs(told.distance_m - seen.distance_m) >= 0.5
