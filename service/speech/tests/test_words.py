import pytest

from sensepath_speech.stress import with_stress
from sensepath_speech.words import phonemes, stressed, unstressed_words


@pytest.mark.parametrize(
    ("text", "said"),
    [
        ("Гаманець тата", "гамане+ць та+та"),  # from the dictionary
        ("Користувач", "користува+ч"),  # from our own list, which knows better
        ("Мурчик", "му+рчик"),  # nobody knows it: the syllable before the last
        ("Перезапустіть", "перезапусті+ть"),  # what support asks for
        ("від 1 до 300", "від одного+ до трьохсо+т"),
        ("від 0,5 до 2", "від полови+ни до двох"),
        ("Wi-Fi і VPN", "вай фай і ві пі ен"),
        ("Shift, Delete", "шифт, ділі+т"),
        ("Control", "контро+л"),
        ("Alt+2", "альт два"),
        ("дім", "дім"),  # one syllable needs no mark
        ("Жовто-синій шарф", "жо+вто-си+ній шарф"),
    ],
)
def test_every_word_of_two_syllables_gets_a_stress(text: str, said: str) -> None:
    assert stressed(text, with_stress) == said
    assert unstressed_words(stressed(text, with_stress)) == []


@pytest.mark.parametrize(
    ("text", "said"),
    [
        # Numbers after "from" and "to" are in the genitive, whatever the number is.
        ("від 3 до 6", "від трьох до шести+"),
        ("до 30 хв", "до тридцяти+ хвили+н"),
        ("протягом 21 хв", "про+тягом двадцяти+ одніє+ї хвили+ни"),
        # A hyphen is a range only between two rising numbers.
        ("3-5 хв", "від трьох до п'яти+ хвили+н"),
        ("2026-12-31", "три+дцять пе+ршого гру+дня дві ти+сячі два+дцять шо+стого ро+ку"),
        ("Код 12-34", "код двана+дцять, три+дцять чоти+ри"),
        ("Телефон 067-123-45-67", "телефо+н нуль шість сім, сто два+дцять три, со+рок п'ять, шістдеся+т сім"),
        # Nothing is counted by it, so it is the name of a flat or a part of a code.
        ("Ключі 12-34", "ключі+ двана+дцять, три+дцять чоти+ри"),
        ("Зазвичай 50–100.", "зазвича+й від п'ятдесяти+ до ста."),
        ("5,00 USD", "п'ять до+ларів"),
        ("Оплатити 1,00 USD", "оплати+ти оди+н до+лар"),
        ("13,22 USD", "трина+дцять до+ларів два+дцять два це+нти"),
        # Decimals and measures are said as words.
        ("3.5 грн", "три гри+вні п'ятдеся+т копі+йок"),
        ("21 грн", "два+дцять одна+ гри+вня"),
        ("0,5 м", "нуль ці+лих п'ять деся+тих ме+тра"),
        ("5 м", "п'ять ме+трів"),
        ("3,25", "три ко+ма два+дцять п'ять"),
        ("Версія 2.10", "ве+рсія два кра+пка де+сять"),
        # Names of keys.
        ("Shift+Tab, Alt+E, Backspace", "шифт таб, альт і, бе+кспейс"),
    ],
)
def test_numbers_and_keys_are_said_as_people_say_them(text: str, said: str) -> None:
    assert stressed(text, with_stress) == said


def test_only_words_we_have_checked_get_a_stress_in_a_recording() -> None:
    assert unstressed_words(stressed("Мурчик і користувач")) == ["мурчик"]


@pytest.mark.parametrize(
    ("text", "said"),
    [
        ("Код 0501", "код нуль п'ять нуль оди+н"),
        ("Код 1234567", "код оди+н два три чоти+ри п'ять шість сім"),
        ("Полиця 12", "поли+ця двана+дцять"),
    ],
)
def test_codes_are_said_by_digits(text: str, said: str) -> None:
    assert stressed(text, with_stress) == said


@pytest.mark.parametrize(
    ("text", "said"),
    [
        ("Чашка Dell", "ча+шка делл"),
        ("Рыба", "ри+ба"),
        ("SensePath", "се+нсПас".lower()),
    ],
)
def test_other_letters_are_said_about_as_they_sound(text: str, said: str) -> None:
    assert stressed(text, with_stress) == said


@pytest.mark.parametrize(
    ("text", "said"),
    [
        ("1 січня", "пе+ршого сі+чня"),
        ("31 грудня 2026 р.", "три+дцять пе+ршого гру+дня дві ти+сячі два+дцять шо+стого ро+ку."),
        ("20 трав. 2030 року", "двадця+того тра+вня дві ти+сячі тридця+того ро+ку"),
        ("о 14:05", "о чотирна+дцятій нуль п'ять"),
        ("07:36", "сім три+дцять шість"),
        ("о 07:05", "о сьо+мій нуль п'ять"),
        ("до 9:30", "до де+в'ять три+дцять"),
        ("3 січня 2027\u00a0р. о 9:00", "тре+тього сі+чня дві ти+сячі два+дцять сьо+мого ро+ку о дев'я+тій"),
        ("До 2027 р. Потім 10\u00a0000", "до дві ти+сячі два+дцять сьо+мого ро+ку. по+тім де+сять ти+сяч"),
        ("3 речі", "три ре+чі"),
    ],
)
def test_dates_and_times_are_said_like_people_say_them(text: str, said: str) -> None:
    assert stressed(text, with_stress) == said


def test_sounds_of_a_word() -> None:
    assert phonemes("ча+шка") == "ˈt͡ʃaʃkɐ"
