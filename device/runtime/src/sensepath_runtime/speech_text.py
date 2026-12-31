"""Everything the device says, in the user's language (``config.json`` → ``language``).

Sentences are short and start with the most useful word, because the listener is walking.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence

from .package import Settings
from .ports import Banknote, Detection, PageText, Word

#: Horizontal field of view of the OAK-D S2 colour camera, for the clock-face direction.
CAMERA_HFOV_DEGREES = 70
MAX_NAMED = 3

#: Words read with less confidence are mostly dirt, a pattern or a torn letter.
CLEAR_WORD = 0.5
#: Below this about every second number is wrong, above it one in fifty (README, "Reading text").
CLEAR_NUMBER = 0.9
#: When fewer words than this share are clear, the person hears that something is missing.
MOSTLY_CLEAR = 0.7
SPOKEN_SIGNS = frozenset("%₴$€№+=-–—&")

TEXTS: dict[str, dict[str, str]] = {
    "uk": {
        "disclaimer": "Увага: SensePath не є медичним виробом і не гарантує безпеку під час пересування. "
        "Завжди користуйтеся тростиною або іншими звичними засобами.",
        "ready": "Готово. Режим: {mode}.",
        "starting": "Вмикаюся, зачекайте.",
        "readyNoVoice": "Мікрофон не працює, тому голосові команди недоступні. Режим: {mode}.",
        "notReady": "Не готово. {reason}",
        "noCamera": "Не готово. Камера не вмикається. Перевірте кабель і ввімкніть пристрій ще раз.",
        "connectFirst": "Пристрій ще не під’єднано до сайту. Щоб під’єднати, натисніть центральну кнопку.",
        "connecting": "Під’єднуюся, зачекайте.",
        "stillConnecting": "Ще під’єднуюся.",
        "visible": "У вас є три хвилини. Відкрийте на сайті «Мій пристрій» і виберіть «{name}».",
        "connected": "Під’єднано до сайту.",
        "nobodyConnected": "Час для під’єднання минув. Щоб спробувати ще раз, натисніть центральну кнопку.",
        "noInternet": "Немає зв’язку із сайтом. Перевірте інтернет і натисніть центральну кнопку ще раз.",
        "agentSilent": "Не можу під’єднатися: не працює програма зв’язку із сайтом. Увімкніть пристрій ще раз.",
        "loadPackage": "На сайті відкрийте «Мій пристрій» і завантажте конфігурацію на пристрій.",
        "siteRefused": "Сайт не зміг під’єднати пристрій. Спробуйте за кілька хвилин. Якщо не вийде, зверніться в підтримку.",
        "loadPackageFirst": "Пристрій під’єднано, але на ньому ще немає конфігурації. "
        "Завантажте її в розділі «Мій пристрій» на сайті.",
        "loadAnother": "Ця конфігурація не запускається. Завантажте іншу в розділі «Мій пристрій» на сайті "
        "або вимкніть пристрій і ввімкніть ще раз.",
        "packageCame": "Конфігурацію отримано. Вмикаюся, зачекайте.",
        "cannotStart": "Не готово. Програма не запускається. Зверніться в підтримку.",
        "cameraWorks": "Камера працює.",
        "microphoneWorks": "Мікрофон працює.",
        "noSound": "Немає звуку з мікрофона. Перевірте, чи його під’єднано.",
        "knows": "Модель версії {model}, видів речей: {count}.",
        "notOnPhotos": "На фото погано видно предмет. Сфотографуйте його зблизька: {names}.",
        "moreSides": "Щоб я краще впізнавав предмет, сфотографуйте його з іншого боку: {names}.",
        "mode.find": "пошук речей",
        "mode.around": "що навколо",
        "mode.read": "читання тексту",
        "mode.money": "купюри",
        "lookingAtMoney": "Дивлюся.",
        "noMoney": "Купюри не бачу. Розправте її й тримайте перед камерою.",
        "total": "Разом {sum}.",
        "notAccepted": "Такі старі купюри вже не приймають: {values}.",
        "cannotSeeMoney": "Впізнавати купюри цей пристрій ще не вміє. Потрібно встановити програму для читання.",
        "mode.settings": "налаштування",
        "mode.connect": "під’єднання до сайту",
        "reading": "Читаю.",
        "noText": "Тексту не бачу. Піднесіть його до камери або відсуньте трохи далі.",
        "unreadable": "Бачу текст, але не можу прочитати. Вирівняйте сторінку й перевірте освітлення.",
        "partly": "Частину тексту не розібрав.",
        "cutOff": "Текст не вміщається: {sides}.",
        "above": "зверху",
        "below": "знизу",
        "unsure": "мабуть",
        "cannotReadHere": "Читати текст цей пристрій ще не вміє. Потрібно встановити програму для читання.",
        "cannotRead": "Не вдалося прочитати. Спробуйте ще раз.",
        "nothing": "Нічого не бачу.",
        "cameraStarting": "Камера ще вмикається. Спробуйте за кілька секунд.",
        "cameraLost": "Камера не працює. Перевірте кабель і перезапустіть пристрій.",
        "notSeen": "{name} не бачу.",
        "searching": "Повільно повертайтеся, я шукаю.",
        "ago": "{seconds} {unit} тому було {where}.",
        "lost": "{name} вже не бачу, востаннє {where}.",
        "near": "Зовсім поруч, {where}.",
        "givesUp": "Досі не бачу. Більше не шукаю.",
        "other": "Є несхожа річ: {seen}.",
        "whose": "Не знаю, чиє це: {seen}.",
        "looksLike": "Схоже, ",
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
        "askPowerOff": "Щоб вимкнути пристрій, повторіть команду.",
        "powerOff": "Вимикаюсь.",
        "updating": "Встановлюю оновлення, зачекайте.",
        "updated": "Оновлення встановлено. Повторіть команду.",
        "updateRefused": "Не вдалося запустити оновлення. Працюю з попередньою версією.",
        "nothingStarts": "Не вдалося запустити ні нову, ні попередню версію. Увімкніть пристрій ще раз.",
        "settingsSummary": "Швидкість {rate}, гучність {volume}. "
        "Змінити налаштування можна на сайті або голосом на сторінці налаштувань.",
        "nothingToScroll": "Тут нічого гортати.",
        "notUnderstood": "Не зрозумів команду.",
        "notMine": "Запам'ятав, це чужа річ. Якщо помилка, скажіть: таки мої.",
        "mineAfterAll": "Добре, вважаю цю річ вашою.",
        "nothingToTakeBack": "Немає чого скасовувати.",
        "askFirst": "Спершу запитайте, де ваша річ, а тоді скажіть, що це не вона.",
        "noMicrophone": "Голосові команди вимкнено.",
        "noClasses": "У пакеті немає класів.",
    },
    "en": {
        "disclaimer": "Warning: SensePath is not a medical device and does not guarantee safety while moving. "
        "Always use your cane or other usual aids.",
        "ready": "Ready. Mode: {mode}.",
        "starting": "Starting, please wait.",
        "readyNoVoice": "The microphone does not work, so voice commands are not available. Mode: {mode}.",
        "notReady": "Not ready. {reason}",
        "noCamera": "Not ready. The camera does not start. Check the cable and turn the device on again.",
        "connectFirst": "The device is not connected to the website yet. To connect it, press the centre button.",
        "connecting": "Connecting, please wait.",
        "stillConnecting": "Still connecting.",
        "visible": "You have three minutes. Open My device on the website and choose {name}.",
        "connected": "Connected to the website.",
        "nobodyConnected": "The time to connect has run out. To try again, press the centre button.",
        "noInternet": "The website cannot be reached. Check the internet and press the centre button again.",
        "agentSilent": "I cannot connect: the program that talks to the website does not work. Turn the device on again.",
        "loadPackage": "Open My device on the website and load a configuration onto the device.",
        "siteRefused": "The website could not connect the device. Try again in a few minutes. If that fails, contact support.",
        "loadPackageFirst": "The device is connected but has no configuration yet. Load it in My device on the website.",
        "loadAnother": "This configuration does not start. Load another one in My device on the website, "
        "or turn the device off and on again.",
        "packageCame": "The configuration is here. Starting, please wait.",
        "cannotStart": "Not ready. The program does not start. Contact support.",
        "cameraWorks": "The camera works.",
        "microphoneWorks": "The microphone works.",
        "noSound": "There is no sound from the microphone. Check that it is connected.",
        "knows": "Model version {model}, kinds of things: {count}.",
        "notOnPhotos": "The thing is hard to see on its photos. Take a photo from closer: {names}.",
        "moreSides": "To help me recognise the thing better, take a photo from another side: {names}.",
        "mode.find": "find things",
        "mode.around": "what is around",
        "mode.read": "reading text",
        "mode.money": "banknotes",
        "lookingAtMoney": "Looking.",
        "noMoney": "I see no banknote. Flatten it and hold it in front of the camera.",
        "total": "{sum} in all.",
        "notAccepted": "Old notes that are no longer accepted: {values}.",
        "cannotSeeMoney": "This device cannot recognise banknotes yet. The reading program has to be installed.",
        "mode.settings": "settings",
        "mode.connect": "connecting to the website",
        "reading": "Reading.",
        "noText": "I see no text. Hold it in front of the camera or a little farther away.",
        "unreadable": "I see text but cannot read it. Straighten the page and check the light.",
        "partly": "I could not make out a part of the text.",
        "cutOff": "The text does not fit: {sides}.",
        "above": "above",
        "below": "below",
        "unsure": "probably",
        "cannotReadHere": "This device cannot read text yet. The reading program has to be installed.",
        "cannotRead": "Reading failed. Try again.",
        "nothing": "I see nothing.",
        "cameraStarting": "The camera is starting. Try again in a few seconds.",
        "cameraLost": "The camera does not work. Check the cable and restart the device.",
        "notSeen": "I do not see {name}.",
        "searching": "Turn slowly, I am looking.",
        "ago": "{seconds} {unit} ago it was {where}.",
        "lost": "I no longer see {name}, last seen {where}.",
        "near": "Very close, {where}.",
        "givesUp": "Still nothing. I have stopped looking.",
        "other": "There is one that looks different: {seen}.",
        "whose": "I do not know whose it is: {seen}.",
        "looksLike": "Looks like ",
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
        "askPowerOff": "To turn the device off, repeat the command.",
        "powerOff": "Turning off.",
        "updating": "Installing an update, please wait.",
        "updated": "The update is installed. Repeat the command.",
        "updateRefused": "The update could not be started. Working with the previous version.",
        "nothingStarts": "Neither the new nor the previous version could be started. Turn the device on again.",
        "settingsSummary": "Speed {rate}, volume {volume}. Change settings on the website or by voice on its settings page.",
        "nothingToScroll": "Nothing to scroll here.",
        "notUnderstood": "I did not understand.",
        "notMine": "Remembered: not yours. If that is wrong, say: mine after all.",
        "mineAfterAll": "All right, I take it for yours.",
        "nothingToTakeBack": "There is nothing to take back.",
        "askFirst": "First ask where your thing is, then say that this is not it.",
        "noMicrophone": "Voice commands are off.",
        "noClasses": "The package has no classes.",
    },
}

#: Spoken names of the starter library (catalog's StarterLibrary migration). Other classes bring their name in the package.
NAMES: dict[str, dict[str, str]] = {
    "uk": {
        **{
            f"uah-{n}": f"{n} {'гривня' if n == 1 else 'гривні' if n == 2 else 'гривень'}"
            for n in (1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000)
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
        **{f"uah-{n}": f"{n} hryvni{'a' if n == 1 else 'as'}" for n in (1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000)},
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

    def page(self, page: PageText) -> str:
        if not page.rows and not page.unread:
            return self.text("noText")
        words = [word for row in page.rows for word in row if _says_something(word.text)]
        clear = [word for word in words if word.confidence >= CLEAR_WORD]
        if not clear:
            return self.text("unreadable")
        said = [_sentences([self._row(row) for row in page.rows])]
        if len(clear) < MOSTLY_CLEAR * (len(words) + page.unread):
            said.append(self.text("partly"))
        if page.cut:
            said.append(self.text("cutOff", sides=", ".join(self.text(side) for side in page.cut)))
        return " ".join(said)

    def money(self, notes: Sequence[Banknote], settings: Settings) -> str:
        if not notes:
            return self.text("noMoney")
        if len(notes) == 1:
            said = [_capital(self._hryvnias(notes[0].value)) + "."]
        else:
            each = (f"{self._hryvnias(note.value)} {self.direction(note.x, settings.direction)}" for note in notes)
            said = [", ".join(each) + "."]
        old = [note.value for note in notes if not note.accepted]
        if len(notes) - len(old) > 1:
            # Only what can be paid with is worth adding up.
            said.append(self.text("total", sum=self._hryvnias(sum(note.value for note in notes if note.accepted))))
        if old:
            said.append(self.text("notAccepted", values=", ".join(str(value) for value in old)))
        return " ".join(said)

    def _hryvnias(self, n: int) -> str:
        if self.language != "uk":
            return f"{n} hryvni{'a' if n == 1 else 'as'}"
        few = n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14)
        one = n % 10 == 1 and n % 100 != 11
        return f"{n} {'гривня' if one else 'гривні' if few else 'гривень'}"

    def _row(self, row: Sequence[Word]) -> str:
        words = []
        for word in row:
            number = any(sign.isdigit() for sign in word.text)
            if number and word.confidence < CLEAR_NUMBER:
                # A wrong letter is heard, a wrong digit in a dose or a price is not.
                words.append(f"{self.text('unsure')} {word.text}")
            elif word.confidence >= CLEAR_WORD and (_says_something(word.text) or word.text in SPOKEN_SIGNS):
                words.append(word.text)
        return " ".join(words)

    def describe(self, found: list[Detection], settings: Settings) -> str:
        visible = sorted(self._visible(found, settings), key=lambda d: d.confidence, reverse=True)[:MAX_NAMED]
        if not visible:
            return self.text("nothing")
        return " ".join(self._sentence(d, settings) for d in visible)

    def find(
        self, label: str, found: list[Detection], settings: Settings, own: Sequence[str] = (), asked_for_own: bool = False
    ) -> str:
        """``own``: names of the person's things that will do; without them any thing of the class will.

        Another person's keys must never pass for the own ones, so when only those are in sight the device says so.
        ``asked_for_own``: the person said "my", but there are no photos to tell their thing by.
        """
        best = choose(label, found, settings.threshold, own)
        if best:
            if asked_for_own and best.name is None:
                return self.text("whose", seen=_inside_a_sentence(self._phrase(best, settings)))
            return self._sentence(best, settings)
        answer = _capital(self.text("notSeen", name=self._wanted(label, own)))
        matches = [d for d in found if d.label == label and d.confidence >= settings.threshold]
        if matches:
            answer += " " + self.text("other", seen=_inside_a_sentence(self._phrase(_best(matches), settings)))
        return answer

    def lost(self, label: str, own: Sequence[str], seen: Detection, settings: Settings) -> str:
        where = self.direction(seen.x, settings.direction)
        return _capital(self.text("lost", name=self._wanted(label, own), where=where))

    def ago(self, seconds: float, x: float, settings: Settings) -> str:
        n = max(1, round(seconds))
        unit = _uk_seconds(n) if self.language == "uk" else "second" if n == 1 else "seconds"
        return self.text("ago", seconds=n, unit=unit, where=self.direction(x, settings.direction))

    def near(self, d: Detection, settings: Settings) -> str:
        return self.text("near", where=self.direction(d.x, settings.direction))

    def where(self, d: Detection, settings: Settings) -> str:
        """Only the place: the person knows what they are walking to."""
        return _capital(self.direction(d.x, settings.direction) + self._distance(d)) + "."

    def _wanted(self, label: str, own: Sequence[str]) -> str:
        return ", ".join(self.own_name(n) for n in own) or self.name(label)

    def _distance(self, d: Detection) -> str:
        return "" if d.distance_m is None else ", " + self.text("distance", meters=self._meters(d.distance_m))

    def own_name(self, name: str) -> str:
        return _inside_a_sentence(name)

    def _visible(self, found: list[Detection], settings: Settings) -> list[Detection]:
        active = set(settings.active_classes)
        return [d for d in found if d.confidence >= settings.threshold and (not active or d.label in active)]

    def _sentence(self, d: Detection, settings: Settings) -> str:
        return _capital(self._phrase(d, settings)) + "."

    def _phrase(self, d: Detection, settings: Settings) -> str:
        name = self.own_name(d.name) if d.name else self.name(d.label)
        where = self.direction(d.x, settings.direction)
        own_in_doubt = d.name is not None and not d.surely_own
        if own_in_doubt:
            name = self.text("looksLike") + name
        if settings.uncertainty == "percent":
            value = round(d.confidence * 100)
            head = f"{name}, {self.text('percent', value=value, unit=_uk_percent(value))}, {where}"
        else:
            hedge = "" if own_in_doubt else self._hedge(d.confidence)
            head = f"{hedge}{name} {where}"
        return head + self._distance(d)

    def _hedge(self, confidence: float) -> str:
        return "" if confidence >= 0.85 else self.text("probably") if confidence >= 0.6 else self.text("maybe")

    def direction(self, x: float, style: str) -> str:
        if style == "clock":
            hour = round(12 + (x - 0.5) * CAMERA_HFOV_DEGREES / 30)
            return self.text("clock", hour=(hour - 1) % 12 + 1)
        return self.text("left") if x < 1 / 3 else self.text("right") if x > 2 / 3 else self.text("ahead")

    def _meters(self, distance: float) -> str:
        # Half-metre steps are enough for walking; "1,5 метра" also keeps Ukrainian grammar simple.
        value = max(0.5, round(distance * 2) / 2)
        return f"{value:.1f}".replace(".", ",") if self.language == "uk" else f"{value:.1f}"


def choose(label: str, found: list[Detection], threshold: float, own: Sequence[str] = ()) -> Detection | None:
    """The thing to lead to: one of the person's own ones when they asked for those, otherwise the best of its kind."""
    fit = [d for d in found if d.label == label and d.confidence >= threshold and (not own or d.name in own)]
    return _best(fit) if fit else None


def _best(found: list[Detection]) -> Detection:
    """The person's own thing before a clearer one of somebody else."""
    return max(found, key=lambda d: (d.name is not None, d.confidence))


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


def _uk_seconds(n: int) -> str:
    if n % 10 == 1 and n % 100 != 11:
        return "секунду"
    if n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14):
        return "секунди"
    return "секунд"


def _says_something(text: str) -> bool:
    return any(sign.isalnum() for sign in text)


def _sentences(rows: Sequence[str]) -> str:
    """Rows of a sign have no full stops, so without a pause they would run together."""
    text = ""
    for row in filter(None, rows):
        if text.endswith("-") and len(text) > 1 and text[-2].isalpha() and row[0].islower():
            text = text[:-1] + row
        elif not text or row[0].islower() or text[-1] in ".,:;!?-–—":
            text += f" {row}"
        else:
            text += f". {row}"
    text = text.strip()
    return text if text.endswith((".", "!", "?")) else f"{text}."
