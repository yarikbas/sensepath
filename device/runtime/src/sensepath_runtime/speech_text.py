"""Everything the device says, in the user's language (``config.json`` → ``language``).

Sentences are short and start with the most useful word, because the listener is walking.
"""

from __future__ import annotations

from collections.abc import Mapping

from .package import Settings
from .ports import Detection

#: Horizontal field of view of the OAK-D S2 colour camera, for the clock-face direction.
CAMERA_HFOV_DEGREES = 70
MAX_NAMED = 3

TEXTS: dict[str, dict[str, str]] = {
    "uk": {
        "disclaimer": "Увага: SensePath не є медичним виробом і не гарантує безпеку під час пересування. "
        "Завжди користуйтеся тростиною або іншими звичними засобами.",
        "ready": "Готово. Режим: {mode}.",
        "mode.find": "пошук речей",
        "mode.around": "що навколо",
        "mode.settings": "налаштування",
        "nothing": "Нічого не бачу.",
        "cameraStarting": "Камера ще вмикається. Спробуйте за кілька секунд.",
        "cameraLost": "Камера не працює. Перевірте кабель і перезапустіть пристрій.",
        "notSeen": "{name} не бачу.",
        "probably": "Мабуть, ",
        "maybe": "Можливо, ",
        "left": "ліворуч",
        "ahead": "прямо",
        "right": "праворуч",
        "clock": "на {hour} годині",
        "distance": "{meters} метра",
        "percent": "{value} {unit}",
        "volume": "Гучність {volume}.",
        "status": "Режим: {mode}. Модель версії {model}, налаштування версії {config}.",
        "powerOff": "Вимикаюсь.",
        "settingsSummary": "Швидкість {rate}, гучність {volume}. "
        "Змінити налаштування можна на сайті або голосом на сторінці налаштувань.",
        "nothingToScroll": "Тут нічого гортати.",
        "notUnderstood": "Не зрозумів команду.",
        "noMicrophone": "Голосові команди вимкнено.",
        "noClasses": "У пакеті немає класів.",
    },
    "en": {
        "disclaimer": "Warning: SensePath is not a medical device and does not guarantee safety while moving. "
        "Always use your cane or other usual aids.",
        "ready": "Ready. Mode: {mode}.",
        "mode.find": "find things",
        "mode.around": "what is around",
        "mode.settings": "settings",
        "nothing": "I see nothing.",
        "cameraStarting": "The camera is starting. Try again in a few seconds.",
        "cameraLost": "The camera does not work. Check the cable and restart the device.",
        "notSeen": "I do not see {name}.",
        "probably": "Probably ",
        "maybe": "Maybe ",
        "left": "on the left",
        "ahead": "ahead",
        "right": "on the right",
        "clock": "at {hour} o'clock",
        "distance": "{meters} meters",
        "percent": "{value} percent",
        "volume": "Volume {volume}.",
        "status": "Mode: {mode}. Model version {model}, settings version {config}.",
        "powerOff": "Turning off.",
        "settingsSummary": "Speed {rate}, volume {volume}. Change settings on the website or by voice on its settings page.",
        "nothingToScroll": "Nothing to scroll here.",
        "notUnderstood": "I did not understand.",
        "noMicrophone": "Voice commands are off.",
        "noClasses": "The package has no classes.",
    },
}

#: Spoken names of the starter library (catalog's StarterLibrary migration). Other classes bring their name in the package.
NAMES: dict[str, dict[str, str]] = {
    "uk": {
        **{
            f"uah-{n}": f"{n} {'гривня' if n == 1 else 'гривні' if n == 2 else 'гривень'}"
            for n in (1, 2, 5, 10, 20, 50, 100, 200, 500, 1000)
        },
        "keys": "ключі",
        "wallet": "гаманець",
        "phone": "телефон",
        "glasses": "окуляри",
        "bank-card": "банківська картка",
        "cup": "чашка",
        "plate": "тарілка",
        "bottle": "пляшка",
        "remote-control": "пульт",
        "headphones": "навушники",
        "bag": "сумка",
        "door": "двері",
        "chair": "стілець",
        "table": "стіл",
    },
    "en": {
        **{f"uah-{n}": f"{n} hryvni{'a' if n == 1 else 'as'}" for n in (1, 2, 5, 10, 20, 50, 100, 200, 500, 1000)},
        "bank-card": "bank card",
        "remote-control": "remote control",
    },
}


class Phrases:
    def __init__(self, language: str, names: Mapping[str, str] | None = None) -> None:
        """``names``: what the owners of the classes called them (from the package)."""
        self.language = language if language in TEXTS else "uk"
        self._texts = TEXTS[self.language]
        own = {label: _inside_a_sentence(name) for label, name in (names or {}).items() if label not in NAMES["uk"]}
        self._names = {**own, **NAMES.get(self.language, {})}

    def text(self, key: str, **params: object) -> str:
        return self._texts[key].format(**params)

    def name(self, label: str) -> str:
        return self._names.get(label) or label.replace("-", " ").replace("_", " ")

    def mode(self, mode: str) -> str:
        return self.text(f"mode.{mode}")

    def describe(self, found: list[Detection], settings: Settings) -> str:
        visible = sorted(self._visible(found, settings), key=lambda d: d.confidence, reverse=True)[:MAX_NAMED]
        if not visible:
            return self.text("nothing")
        return " ".join(self._sentence(d, settings) for d in visible)

    def find(self, label: str, found: list[Detection], settings: Settings) -> str:
        matches = [d for d in found if d.label == label and d.confidence >= settings.threshold]
        if not matches:
            return _capital(self.text("notSeen", name=self.name(label)))
        return self._sentence(max(matches, key=lambda d: d.confidence), settings)

    def _visible(self, found: list[Detection], settings: Settings) -> list[Detection]:
        active = set(settings.active_classes)
        return [d for d in found if d.confidence >= settings.threshold and (not active or d.label in active)]

    def _sentence(self, d: Detection, settings: Settings) -> str:
        name = d.name or self.name(d.label)
        where = self._direction(d.x, settings.direction)
        if settings.uncertainty == "percent":
            value = round(d.confidence * 100)
            head = f"{name}, {self.text('percent', value=value, unit=_uk_percent(value))}, {where}"
        else:
            hedge = "" if d.confidence >= 0.85 else self.text("probably") if d.confidence >= 0.6 else self.text("maybe")
            head = f"{hedge}{name} {where}"
        if d.distance_m is not None:
            head += ", " + self.text("distance", meters=self._meters(d.distance_m))
        return _capital(head) + "."

    def _direction(self, x: float, style: str) -> str:
        if style == "clock":
            hour = round(12 + (x - 0.5) * CAMERA_HFOV_DEGREES / 30)
            return self.text("clock", hour=(hour - 1) % 12 + 1)
        return self.text("left") if x < 1 / 3 else self.text("right") if x > 2 / 3 else self.text("ahead")

    def _meters(self, distance: float) -> str:
        # Half-metre steps are enough for walking; "1,5 метра" also keeps Ukrainian grammar simple.
        value = max(0.5, round(distance * 2) / 2)
        return f"{value:.1f}".replace(".", ",") if self.language == "uk" else f"{value:.1f}"


def _capital(text: str) -> str:
    return text[:1].upper() + text[1:]


def _inside_a_sentence(name: str) -> str:
    """«Моя чашка» -> «моя чашка», but «USB-флешка» stays."""
    return name if name[1:2].isupper() else name[:1].lower() + name[1:]


def _uk_percent(n: int) -> str:
    if n % 10 == 1 and n % 100 != 11:
        return "відсоток"
    if n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14):
        return "відсотки"
    return "відсотків"
