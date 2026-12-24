import pytest
from test_runtime import FakeListener, make

from sensepath_runtime.runtime import VOICE_COMMANDS
from sensepath_runtime.spoken_names import SpokenNames, spoken_number
from sensepath_runtime.what_can_be_said import what_can_be_said


def said(*names, language="uk"):
    return what_can_be_said(language, VOICE_COMMANDS[language], names)


def test_every_command_can_be_said_as_it_is():
    phrases = said("ключі")

    assert {"що навколо", "що переді мною", "це не мої", "яка це купюра", "вимкнути"} <= set(phrases)
    assert "знайди" not in phrases  # it needs a thing


@pytest.mark.parametrize(
    ("name", "phrase"),
    [
        ("Ключі", "знайди ключі"),
        ("Ключі", "де мої ключі"),
        ("Двері", "де двері"),
        ("Сумка", "де моя сумка"),
        ("Ключі від машини", "знайди мої ключі від машини"),
        ("Сумка для ноутбука", "знайди сумку для ноутбука"),
        ("Пальто", "де моє пальто"),
        ("Сумка", "де сумка"),
        ("Сумка", "шукай сумку"),
        ("Сумка", "знайди мою сумку"),
        ("Банківська картка", "знайди банківську картку"),
        ("Синя чашка", "знайди синю чашку"),
        ("Гаманець", "знайди мій гаманець"),
        ("Пульт", "знайди пульт"),
        ("500 гривень", "знайди п'ятсот гривень"),
        ("1 гривня", "знайди одну гривню"),
        ("1 гривня", "де одна гривня"),
        ("2 гривні", "знайди дві гривні"),
        ("1000 гривень", "знайди тисячу гривень"),
        ("100 гривень", "знайди сто"),
        ("Банківська картка", "знайди картку"),
        ("Банківська картка", "де моя картка"),
        ("Кабель 25", "знайди кабель двадцять п'ять"),
        ("Кабель 2000", "знайди кабель дві тисячі"),
        ("Мої старі ключі", "знайди мої старі ключі"),
    ],
)
def test_a_thing_is_asked_for_with_every_verb_and_the_endings_people_use(name, phrase):
    assert phrase in said(name)


@pytest.mark.parametrize(
    ("name", "phrase"),
    [
        ("Сумка", "де сумку"),
        ("Сумка", "шукай сумка"),
        ("Сумка", "шукай мої сумка"),
        ("Окуляри", "де моя окуляри"),
        ("500 гривень", "знайди мої п'ятсот гривень"),
        ("500 гривень", "знайди гривень"),
        ("Кабель 5", "знайди п'ять"),
        ("Ключі від машини", "знайди машини"),
    ],
)
def test_what_nobody_says_is_left_out_because_noise_is_heard_as_it(name, phrase):
    assert phrase not in said(name)


def test_a_name_with_a_number_nobody_can_say_is_left_out():
    assert not any("7315" in phrase for phrase in said("Кабель 7315"))


def test_my_is_not_said_twice():
    assert not any("мої мої" in phrase for phrase in said("Мої ключі"))


def test_the_same_in_english():
    phrases = said("Keys", "500 hryvnias", language="en")

    assert "find cable twenty five" in said("Cable 25", language="en")
    assert {"where are my keys", "find keys", "find five hundred hryvnias", "stop"} <= set(phrases)


def test_the_device_listens_for_the_things_of_its_package(tmp_path):
    listener = FakeListener("знайди ключі")
    runtime, _, speaker = make(tmp_path, listener)

    runtime.gesture("hold-center")

    assert {"знайди ключі", "знайди п'ятсот гривень", "стоп"} <= set(listener.expected)
    assert speaker.said[-1].startswith("Ключі не бачу")


@pytest.mark.parametrize("language", ["uk", "en"])
def test_the_device_understands_all_that_it_listens_for(tmp_path, language):
    from helpers import SETTINGS

    listener = FakeListener("")
    runtime, _, speaker = make(tmp_path, listener, settings={**SETTINGS, "language": language})
    runtime.gesture("hold-center")
    puzzled = speaker.said[-1]

    not_understood = []
    for phrase in listener.expected:
        speaker.said.clear()
        listener.heard = phrase
        runtime.gesture("hold-center")
        if puzzled in speaker.said:
            not_understood.append(phrase)

    assert listener.expected
    assert not not_understood


NAMES = ("Ключі", "Банківська картка", "Синя чашка", "Чорна чашка", "Сумка для ноутбука", "1 гривня", "2 гривні", "20 гривень")
NAMES += ("50 гривень", "100 гривень", "200 гривень", "500 гривень", "1000 гривень", "Пульт", "Двері")
NAMES += ("Кабель 5", "Кабель 25", "Кабель 150", "Кабель 1000", "Кабель 2000")


@pytest.mark.parametrize("name", NAMES)
def test_what_is_heard_leads_to_the_thing_it_was_written_for(name):
    names = SpokenNames("uk", {name: name for name in NAMES})
    others = {phrase for other in NAMES if other != name for phrase in said(other)}

    phrases = set(said(name)) - others  # «чашка» alone is the blue one or the black one

    assert phrases
    assert {names.find(phrase.split(" ", 1)[1]) for phrase in phrases} == {name}


@pytest.mark.parametrize("language", ["uk", "en"])
def test_every_number_that_is_said_is_understood(language):
    understood = {number: said for number in range(1, 3000) if (said := spoken_number(language, number))}

    assert {25, 100, 500, 525, 1000} <= set(understood)
    for number, said_number in understood.items():
        assert SpokenNames(language, {number: f"x {number}"}).find(f"x {said_number}") == number, said_number
