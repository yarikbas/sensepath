"""Ukrainian text to the phonemes HolosTTS knows. Stress is a "+" after the vowel."""

import re
from collections.abc import Callable
from pathlib import Path

STRESS = {word.replace("+", ""): word for word in (Path(__file__).parent / "stress.txt").read_text(encoding="utf-8").split()}

# What is not written with Ukrainian letters, as it is said.
SAID = {
    "wi-fi": "вай фай", "vpn": "ві пі ен", "shift": "шифт", "delete": "ділі+т",
    "backspace": "бе+кспейс", "ctrl": "контро+л",
    "control": "контро+л", "sensepath": "се+нсПас", "tab": "таб", "alt": "альт", "enter": "е+нтер",
    "escape": "еске+йп",
    "microsoft edge": "ма+йкрософт едж", "microsoft": "ма+йкрософт", "edge": "едж", "chrome": "хром",
    "google": "ґу+ґл", "windows": "ві+ндовс", "linux": "лі+нукс",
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
HOUR = re.compile(r"\bо ([01]?\d|2[0-3]):(\d\d)\b")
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
    text = ISO_DATE.sub(lambda m: f"{int(m[3])} {MONTH_NAMES[int(m[2]) - 1]} {m[1]} року", text)
    text = DAY.sub(lambda m: f"{ordinal(int(m[1]))} {MONTHS[m[2]]}", text)
    text = YEAR.sub(lambda m: f"дві ти+сячі {ordinal(int(m[1]))} ро+ку", text)
    text = HOUR.sub(lambda m: _at(int(m[1]), m[2]), text)
    text = TIME.sub(lambda m: f"{int(m[1])} {m[2]}", text)
    text = CHAIN.sub(_chain, text)
    return MEASURE.sub(_measure, text)


ISO_DATE = re.compile(r"\b(20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?![\w-])")
MONTH_NAMES = list(MONTHS)[:12]
# Numbers joined by hyphens: a range, a code or a telephone.
CHAIN = re.compile(r"(?<![\d–-])\d+(?:[–-]\d+)+(?![\d])")
CODE = re.compile(r"(?:\b[Кк]од|\b[Нн]омер|№)\s*:?\s*$")


def _chain(found: re.Match[str]) -> str:
    """Two rising numbers that count something are a range; others are said one after another."""
    parts = re.split("[–-]", found[0])
    before = found.string[: found.start()]
    padded = any(len(part) > 1 and part.startswith("0") for part in parts)
    after = found.string[found.end() :]
    counts = "–" in found[0] or re.match(r"\s?[^\W\d_]|\s?%", after) or re.search(r"\b[Вв]ід $", before)
    if len(parts) == 2 and counts and not padded and int(parts[0]) < int(parts[1]) and not CODE.search(before):
        return f"{parts[0]} до {parts[1]}" if re.search(r"\b[Вв]ід $", before) else f"від {parts[0]} до {parts[1]}"
    return ", ".join(parts)


# Genitive of the numbers, for "from" and "to".
OF_ONES = [
    "нуля+", "одного+", "двох", "трьох", "чотирьо+х", "п'яти+", "шести+", "семи+", "восьми+", "дев'яти+",
    "десяти+", "одинадцяти+", "дванадцяти+", "тринадцяти+", "чотирнадцяти+", "п'ятнадцяти+", "шістнадцяти+",
    "сімнадцяти+", "вісімнадцяти+", "дев'ятнадцяти+",
]  # fmt: skip
OF_TENS = [
    "_", "_", "двадцяти+", "тридцяти+", "сорока+", "п'ятдесяти+", "шістдесяти+", "сімдесяти+", "вісімдесяти+",
    "дев'яно+ста",
]  # fmt: skip
OF_HUNDREDS = [
    "_", "ста", "двохсо+т", "трьохсо+т", "чотирьохсо+т", "п'ятисо+т", "шестисо+т", "семисо+т", "восьмисо+т",
    "дев'ятисо+т",
]  # fmt: skip


def genitive(value: int, feminine: bool = False) -> str:
    if value >= 1000:
        thousands, rest = divmod(value, 1000)
        if thousands == 1:
            head = "ти+сячі"
        elif thousands % 10 == 1 and thousands % 100 != 11:
            head = f"{genitive(thousands, True)} ти+сячі"
        else:
            head = f"{genitive(thousands)} ти+сяч"
        return f"{head} {genitive(rest, feminine)}" if rest else head
    if value >= 100:
        hundreds, rest = divmod(value, 100)
        return f"{OF_HUNDREDS[hundreds]} {genitive(rest, feminine)}" if rest else OF_HUNDREDS[hundreds]
    if value >= 20:
        tens, rest = divmod(value, 10)
        return f"{OF_TENS[tens]} {genitive(rest, feminine)}" if rest else OF_TENS[tens]
    return "одніє+ї" if value == 1 and feminine else OF_ONES[value]


# A measure after a number: with one, with a few, with many, "of one", and whether it is feminine.
UNITS = {
    "м": ("метр", "ме+три", "ме+трів", "ме+тра", False),
    "км": ("кіломе+тр", "кіломе+три", "кіломе+трів", "кіломе+тра", False),
    "см": ("сантиме+тр", "сантиме+три", "сантиме+трів", "сантиме+тра", False),
    "мм": ("міліме+тр", "міліме+три", "міліме+трів", "міліме+тра", False),
    "кг": ("кілогра+м", "кілогра+ми", "кілогра+мів", "кілогра+ма", False),
    "г": ("грам", "гра+ми", "гра+мів", "гра+ма", False),
    "хв": ("хвили+на", "хвили+ни", "хвили+н", "хвили+ни", True),
    "год": ("годи+на", "годи+ни", "годи+н", "годи+ни", True),
    "грн": ("гри+вня", "гри+вні", "гри+вень", "гри+вні", True),
    "usd": ("до+лар", "до+лари", "до+ларів", "до+лара", False),
    "мб": ("мегаба+йт", "мегаба+йти", "мегаба+йтів", "мегаба+йта", False),
    "гб": ("гігаба+йт", "гігаба+йти", "гігаба+йтів", "гігаба+йта", False),
    "кб": ("кілоба+йт", "кілоба+йти", "кілоба+йтів", "кілоба+йта", False),
}  # fmt: skip
# What a hundredth of the money is called, and whether it is feminine.
COINS = {
    "грн": ("копі+йка", "копі+йки", "копі+йок", True),
    "usd": ("цент", "це+нти", "це+нтів", False),
}
# A dot after a shortened word goes with it unless a new sentence follows.
MEASURE = re.compile(
    r"(?:\b([Вв]ід|[Дд]о|[Пп]ротягом) )?(?<![\d.,])(\d{1,6}(?:[.,]\d{1,2})?) ?"
    r"(м|км|см|мм|кг|г|хв|год|грн|USD|МБ|мб|ГБ|гб|КБ|кб)(?![\w'/])(?:\.(?=\s+[\dа-яіїєґ]))?"
)


def _form(value: int, one: str, few: str, many: str) -> str:
    if value % 10 == 1 and value % 100 != 11:
        return one
    return few if value % 10 in (2, 3, 4) and value % 100 not in (12, 13, 14) else many


def _counted(value: int, feminine: bool) -> str:
    said = number(value)
    return re.sub("два$", "дві", re.sub("оди\\+н$", "одна+", said)) if feminine else said


def decimal(whole: str, mark: str, part: str) -> str:
    """A comma, and a dot before one digit, part the tenths; other dots are said as they are written."""
    return f"{digits(whole)} {'ко+ма' if mark == ',' or len(part) == 1 else 'кра+пка'} {digits(part)}"


def _measure(found: re.Match[str]) -> str:
    bound, written, unit = found[1], found[2].replace(".", ","), found[3].lower()
    one, few, many, of_one, feminine = UNITS[unit]
    whole, _, part = written.partition(",")
    value = int(whole)
    if unit in COINS and part and not bound:
        *names, of_coins = COINS[unit]
        coins = int(part.ljust(2, "0"))
        said = f"{_counted(value, feminine)} {_form(value, one, few, many)}"
        change = f"{_counted(coins, of_coins)} {_form(coins, *names)}"
        return f"{said} {change}" if coins else said
    if part:
        amount = (BOUNDS if bound else SAID).get(written) or decimal(whole, ",", part)
        amount, noun = ("півтори+" if written == "1,5" and feminine else amount), of_one
    elif bound:
        amount, noun = genitive(value, feminine), _form(value, of_one, many, many)
    else:
        amount, noun = _counted(value, feminine), _form(value, one, few, many)
    return f"{bound} {amount} {noun}" if bound else f"{amount} {noun}"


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


# Bounds in form hints take the genitive. Never change an isolated button number or code.
BOUNDS = {
    "0": "нуля+", "0,01": "одніє+ї со+тої", "0,5": "полови+ни", "1": "одного+",
    "2": "двох", "10": "десяти+", "12": "дванадцяти+", "15": "п'ятнадцяти+",
    "20": "двадцяти+", "50": "п'ятдесяти+", "60": "шістдесяти+", "95": "дев'яно+ста п'яти+",
    "100": "ста", "150": "ста п'ятдесяти+", "200": "двохсо+т", "300": "трьохсо+т",
    "1000": "ти+сячі", "4000": "чотирьо+х ти+сяч",
}  # fmt: skip


# Letters of the keys, as they are named.
LETTERS = dict(zip(
    "abcdefghijklmnopqrstuvwxyz",
    ["ей", "бі", "сі", "ді", "і", "еф", "джі", "ейч", "ай", "джей", "кей", "ел", "ем", "ен", "о", "пі", "к'ю", "ар",
     "ес", "ті", "ю", "ві", "да+блю", "екс", "уа+й", "зед"],
    strict=True,
))  # fmt: skip


def _bound(found: re.Match[str]) -> str:
    word, written = found[1], found[2]
    said = BOUNDS.get(written)
    if said is None and "," not in written and len(written) <= MOST_DIGITS and not re.match(r"0\d", written):
        said = genitive(int(written))
    return f"{word} {said or written}"


def stressed(text: str, guess: Callable[[str], str] | None = None) -> str:
    """
    The text as it is said, with the stress in every word of two syllables and more. A word that is not in our own
    list is left without it, or with `guess` gets the one that is found there; then other letters are read, too.
    """
    text = re.sub("[’ʼ`]", "'", dates(text).lower())
    text = re.sub('[«»"“”„]', "", text)
    text = re.sub(r"\s*[(;]\s*|\s+[–—-]\s+|\s*·\s*", ", ", text).replace(")", "")
    text = re.sub(r"\b(alt|shift|ctrl|control)\+([a-z])\b", lambda m: f"{SAID[m[1]]} {LETTERS[m[2]]}", text)
    text = re.sub(r"\b(alt|shift|ctrl|control)\+(?=\w)", lambda m: f"{SAID[m[1]]} ", text)
    # A clock time after "to" is not a count.
    text = re.sub(r"\b(від|до|протягом) (\d+(?:,\d+)?)(?![\w:]|[.,]\d| \d\d\b)", _bound, text)
    for written in sorted(SAID, key=len, reverse=True):
        edge = r"(?<![\w@])" if written[0].isalnum() else ""
        end = r"(?![\w@+])" if written[-1].isalnum() else ""
        text = re.sub(edge + re.escape(written) + end, f" {SAID[written]} ", text)
    text = re.sub(r"(?<![\d.,])(\d+)([.,])(\d+)(?!\d|[.,]\d)", lambda m: decimal(m[1], m[2], m[3]), text)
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
