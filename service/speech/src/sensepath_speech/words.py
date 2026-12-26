"""Ukrainian text to the phonemes HolosTTS knows. Stress is a "+" after the vowel."""

import re
from collections.abc import Callable
from pathlib import Path

STRESS = {word.replace("+", ""): word for word in (Path(__file__).parent / "stress.txt").read_text(encoding="utf-8").split()}

# What is not written with Ukrainian letters, as it is said.
SAID = {
    "control": "контро+л",
    "sensepath": "се+нсПас", "tab": "таб", "alt": "альт", "alt+v": "альт ві", "alt+g": "альт джі",
    "alt+q": "альт к'ю", "enter": "е+нтер", "escape": "еске+йп", "microsoft edge": "ма+йкрософт едж",
    "microsoft": "ма+йкрософт", "edge": "едж", "chrome": "хром", "google": "ґу+ґл", "windows": "ві+ндовс", "linux": "лі+нукс",
    "macos": "мак о ес", "english": "і+нґліш", "zip-файл": "зіп файл", "zip-файлу": "зіп фа+йлу",
    "zip": "зіп", "label studio": "лейбл сту+діо", "coco": "ко+ко", "gmail.com": "джиме+йл кра+пка ком",
    "ukr.net": "укр кра+пка нет", "gmail": "джиме+йл", "jpeg": "джей пег", "png": "пе ен ге",
    "webp": "веб пе", "map@0.5:0.95": "ем а пе", "map@0.75": "ем а пе", "map@0.5": "ем а пе",
    "map": "ем а пе", "f1": "еф оди+н", "f6": "еф шість", "oak-d": "о+ук ді", "nvidia": "енві+діа",
    "https": "ейч ті ті пі ес", "stripe": "страйп", "csv": "сі ес ві", "cvc": "сі ві сі", "uv": "ю ві",
    "loss": "лос", "open images": "о+упен і+міджес", "my-keys": "май кіз", "o": "о",
    "service/ml-worker/readme.md": "рі+дмі", "мб": "мегаба+йтів", "гб": "гігаба+йт", "пк": "пе ка",
    "outlook": "аутлу+к", "icloud": "айкла+уд", "com": "ком", "net": "нет", "ua": "ю ей",
    "1,5": "півтора+", "0,5": "нуль ці+лих п'ять деся+тих", "0,01": "нуль ці+лих одна+ со+та",
    "5,50": "п'ять п'ятдеся+т", "@": "ра+влик", "%": "відсо+тків",
}  # fmt: skip

ONES = [
    "нуль",
    "оди+н",
    "два",
    "три",
    "чоти+ри",
    "п'ять",
    "шість",
    "сім",
    "ві+сім",
    "де+в'ять",
    "де+сять",
    "одина+дцять",
    "двана+дцять",
    "трина+дцять",
    "чотирна+дцять",
    "п'ятна+дцять",
    "шістна+дцять",
    "сімна+дцять",
    "вісімна+дцять",
    "дев'ятна+дцять",
]
TENS = [
    "_",
    "_",
    "два+дцять",
    "три+дцять",
    "со+рок",
    "п'ятдеся+т",
    "шістдеся+т",
    "сімдеся+т",
    "вісімдеся+т",
    "дев'яно+сто",
]
HUNDREDS = [
    "_",
    "сто",
    "дві+сті",
    "три+ста",
    "чоти+риста",
    "п'ятсо+т",
    "шістсо+т",
    "сімсо+т",
    "вісімсо+т",
    "дев'ятсо+т",
]


# Longer numbers are codes and telephones, and so are those that start with a zero.
MOST_DIGITS = 6

# Names in other letters, about as they sound.
LATIN = {
    "sh": "ш", "ch": "ч", "zh": "ж", "kh": "х", "ts": "ц", "ph": "ф", "th": "т", "ck": "к", "oo": "у", "ee": "і",
    "qu": "кв", "a": "а", "b": "б", "c": "к", "d": "д", "e": "е", "f": "ф", "g": "ґ", "h": "г", "i": "і", "j": "дж",
    "k": "к", "l": "л", "m": "м", "n": "н", "o": "о", "p": "п", "q": "к", "r": "р", "s": "с", "t": "т", "u": "у",
    "v": "в", "w": "в", "x": "кс", "y": "і", "z": "з", "ы": "и", "э": "е", "ё": "йо", "ъ": "",
}  # fmt: skip


def digits(written: str) -> str:
    if len(written) > MOST_DIGITS or (len(written) > 1 and written.startswith("0")):
        return " ".join(ONES[int(digit)] for digit in written)
    return number(int(written))


def number(value: int) -> str:
    if value >= 1000:
        thousands, rest = divmod(value, 1000)
        head = {1: "ти+сяча", 2: "дві ти+сячі", 3: "три ти+сячі", 4: "чоти+ри ти+сячі"}.get(
            thousands, f"{number(thousands)} ти+сяч"
        )
        return f"{head} {number(rest)}" if rest else head
    if value >= 100:
        hundreds, rest = divmod(value, 100)
        return f"{HUNDREDS[hundreds]} {number(rest)}" if rest else HUNDREDS[hundreds]
    if value >= 20:
        tens, rest = divmod(value, 10)
        return f"{TENS[tens]} {ONES[rest]}" if rest else TENS[tens]
    return ONES[value]


# "Of the first", for days and years.
ORDINALS = {
    1: "пе+ршого", 2: "дру+гого", 3: "тре+тього", 4: "четве+ртого", 5: "п'я+того", 6: "шо+стого", 7: "сьо+мого",
    8: "во+сьмого", 9: "дев'я+того", 10: "деся+того", 11: "одина+дцятого", 12: "двана+дцятого",
    13: "трина+дцятого", 14: "чотирна+дцятого", 15: "п'ятна+дцятого", 16: "шістна+дцятого", 17: "сімна+дцятого",
    18: "вісімна+дцятого", 19: "дев'ятна+дцятого", 20: "двадця+того", 30: "тридця+того", 40: "сороко+вого",
    50: "п'ятдеся+того", 60: "шістдеся+того", 70: "сімдеся+того", 80: "вісімдеся+того", 90: "дев'яно+стого",
}  # fmt: skip
# As the browser writes them, whole and short.
MONTHS = {
    "січня": "сі+чня", "лютого": "лю+того", "березня": "бе+резня", "квітня": "кві+тня", "травня": "тра+вня",
    "червня": "че+рвня", "липня": "ли+пня", "серпня": "се+рпня", "вересня": "ве+ресня", "жовтня": "жо+втня",
    "листопада": "листопа+да", "грудня": "гру+дня",
    "січ.": "сі+чня", "лют.": "лю+того", "бер.": "бе+резня", "квіт.": "кві+тня", "трав.": "тра+вня",
    "черв.": "че+рвня", "лип.": "ли+пня", "серп.": "се+рпня", "вер.": "ве+ресня", "жовт.": "жо+втня",
    "лист.": "листопа+да", "груд.": "гру+дня",
}  # fmt: skip
DAY = re.compile(rf"\b([1-9]|[12]\d|3[01]) ({'|'.join(map(re.escape, MONTHS))})(?!\w)")
# A year at the end of a sentence keeps its dot.
YEAR = re.compile(r"\b20(?!00)(\d\d) (?:року\b|р\b(?:\.(?!\s*$|\s+[«А-ЯІЇЄҐ]))?)")
HOUR = re.compile(r"\bо (\d|1\d|2[0-3]):(\d\d)\b")
TIME = re.compile(r"\b(\d\d?):(\d\d)\b")


def ordinal(value: int) -> str:
    return ORDINALS.get(value) or f"{TENS[value // 10]} {ORDINALS[value % 10]}"


def _at(hour: int, minutes: str) -> str:
    said = re.sub("ь?ого$", "ій", ordinal(hour)) if hour else "нульо+вій"
    return f"о {said}" if minutes == "00" else f"о {said} {minutes}"


def dates(text: str) -> str:
    """Days, years and times the way people say them."""
    text = re.sub(r"(?<=\d)[\u00a0\u202f](?=\d{3}(?!\d))", "", text)
    text = re.sub("[\u00a0\u202f]", " ", text)
    text = DAY.sub(lambda m: f"{ordinal(int(m[1]))} {MONTHS[m[2]]}", text)
    text = YEAR.sub(lambda m: f"дві ти+сячі {ordinal(int(m[1]))} ро+ку", text)
    text = HOUR.sub(lambda m: _at(int(m[1]), m[2]), text)
    return TIME.sub(r"\1 \2", text)


# The same letters with another stress, by the words around them.
AFTER = r"\b(на|у|в|до|з|із|від|для|без|після|біля|про|по|при|крім) "
CONTEXT = [
    (AFTER + "цього\\b", r"\1 цьо+го"),
    (AFTER + "того\\b", r"\1 то+го"),
    (AFTER + "цьому\\b", r"\1 цьо+му"),
    (AFTER + "одному\\b", r"\1 одно+му"),
    (r"\b(без|крім|три) слова\b", r"\1 сло+ва"),
    (r"\bтри звичайні слова\b", "три звича+йні сло+ва"),
    (r"\b(кожного|наступного|немає) поля\b", r"\1 по+ля"),
    (r"\b(самі|їхні|далі) числа\b", r"\1 чи+сла"),
    (r"^числа над\b", "чи+сла над"),
    (r"\b(жодної|немає) рамки\b", r"\1 ра+мки"),
]  # fmt: skip


def stressed(text: str, guess: Callable[[str], str] | None = None) -> str:
    """
    The text as it is said, with the stress in every word of two syllables and more. A word that is not in our own
    list is left without it, or with `guess` gets the one that is found there; then other letters are read, too.
    """
    text = re.sub("[’ʼ`]", "'", dates(text).lower())
    text = re.sub('[«»"“”„]', "", text)
    text = re.sub(r"\s*[(;]\s*|\s+[–—-]\s+|\s*·\s*", ", ", text).replace(")", "")
    text = re.sub(r"(\d+)[–-](\d+)", r"від \1 до \2", text)
    text = re.sub(r"\balt\+(?=[1-9]\b)", "альт ", text)
    for written in sorted(SAID, key=len, reverse=True):
        edge = r"(?<![\w@])" if written[0].isalnum() else ""
        end = r"(?![\w@+])" if written[-1].isalnum() else ""
        text = re.sub(edge + re.escape(written) + end, f" {SAID[written]} ", text)
    text = re.sub(r"\d+", lambda m: digits(m[0]), text)
    if guess:
        text = re.sub("|".join(LATIN), lambda m: LATIN[m[0]], text)
    for pattern, said in CONTEXT:
        text = re.sub(pattern, said, text)
    text = re.sub(
        r"[а-яіїєґ'+]+",
        lambda m: m[0] if "+" in m[0] else STRESS.get(m[0]) or (guess(m[0]) if guess else m[0]),
        text,
        flags=re.IGNORECASE,
    )
    text = re.sub(r"\s+([,.!?:…])", r"\1", re.sub(r"\s+", " ", text)).strip().lower()
    text = re.sub(r"^[\s,.:!?…]+", "", text)
    return re.sub(r"[,:]+(?=[.!?…])|,(?=[,:])", "", text)


def unstressed_words(text: str) -> list[str]:
    return [w for w in re.findall(r"[а-яіїєґ'+]+", text) if "+" not in w and len(re.findall("[аеиіоуяюєї]", w)) > 1]


VOWELS = {"а": "a", "е": "ɛ", "и": "ɪ", "і": "i", "о": "ɔ", "у": "u"}
WEAK_VOWELS = {"а": "ɐ", "е": "e", "и": "ɪ", "і": "i", "о": "o", "у": "ʊ"}
SOFTENING = {"я": "а", "ю": "у", "є": "е", "ї": "і"}
CONSONANTS = dict(zip(
    "бвгґджзйклмнпрстфхцчшщ",
    ["b", "ʋ", "ɦ", "ɡ", "d", "ʒ", "z", "j", "k", "ɫ", "m", "n", "p", "r", "s", "t", "f", "x", "t͡s", "t͡ʃ", "ʃ", "ʃt͡ʃ"],
    strict=True,
))  # fmt: skip
PAIRS = {"дж": "d͡ʒ", "дз": "d͡z"}


def _soft(sound: str) -> str:
    return sound.replace("ɫ", "l") + ("" if sound.endswith("ʲ") else "ʲ")


def _word(word: str) -> str:
    word = re.sub("'([яюєї])", lambda m: "й" + SOFTENING[m[1]], word).replace("'", "")
    word = word.replace("ться", "цьця").replace("шся", "сься")
    sounds: list[tuple[str, bool, bool]] = []  # the sound, is it a vowel, is it stressed
    i = 0
    while i < len(word):
        letter, following = word[i], word[i + 1 : i + 2]
        stress = following == "+"
        if letter in SOFTENING or letter in VOWELS:
            vowel = letter
            if letter in SOFTENING:
                vowel = SOFTENING[letter]
                if letter != "ї" and sounds and word[i - 1] in "дзлнрстц":
                    sounds[-1] = (_soft(sounds[-1][0]), False, False)
                else:
                    sounds.append(("j", False, False))
            sounds.append(((VOWELS if stress else WEAK_VOWELS)[vowel], True, stress))
            i += stress
        elif letter == "ь" and sounds:
            sounds[-1] = (_soft(sounds[-1][0]), False, False)
        elif word[i : i + 2] in PAIRS and not word.startswith(("від", "під", "над")):
            sounds.append((PAIRS[word[i : i + 2]], False, False))
            i += 1
        elif letter in CONSONANTS:
            sound = CONSONANTS[letter]
            if letter == "в" and (not following or following not in "аеиіоуяюєї"):
                sound = "u̯"
            elif letter == "й" and sounds and sounds[-1][1] and (not following or following not in "аеиоу"):
                sound = "i̯"
            elif following == "і" and letter not in "йчшщж":
                sound = _soft(sound)
            sounds.append((sound, False, False))
        i += 1
    out: list[str] = []
    after_vowel, any_vowel = True, False
    for sound, vowel, stress in sounds:
        if stress:
            # The whole beginning of a word belongs to its first syllable, later one consonant does.
            out.insert(len(out) - (0 if after_vowel else 1) if any_vowel else 0, "ˈ")
        out.append(sound)
        after_vowel, any_vowel = vowel, any_vowel or vowel
    return "".join(out)


def phonemes(said: str) -> str:
    return re.sub(r"[а-яіїєґ'+]+", lambda m: _word(m[0]), said)
