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
        ("Control", "контро+л"),
        ("Alt+2", "альт два"),
        ("дім", "дім"),  # one syllable needs no mark
        ("Жовто-синій шарф", "жо+вто-си+ній шарф"),
    ],
)
def test_every_word_of_two_syllables_gets_a_stress(text: str, said: str) -> None:
    assert stressed(text, with_stress) == said
    assert unstressed_words(stressed(text, with_stress)) == []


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
