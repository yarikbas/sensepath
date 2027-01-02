from string import Formatter

from sensepath_runtime.package import Settings
from sensepath_runtime.ports import Detection
from sensepath_runtime.speech_text import TEXTS, Phrases

UK = Phrases("uk")


def settings(**overrides) -> Settings:
    values = dict(
        language="uk",
        voice="v",
        speech_rate=1.0,
        volume=80,
        uncertainty="words",
        threshold=0.5,
        direction="sides",
        active_classes=(),
        gesture_actions={},
    )
    values.update(overrides)
    return Settings(**values)


def test_names_known_classes_and_falls_back_to_the_key():
    assert UK.name("uah-500") == "500 гривень"
    assert UK.name("keys") == "ключі"
    assert UK.name("my-red-mug") == "my red mug"


def test_own_classes_are_called_what_their_owner_called_them():
    names = {"my-cup": "Моя чашка", "usb-stick": "USB-флешка", "keys": "Ключі"}
    own = Phrases("uk", names)

    assert own.name("my-cup") == "моя чашка"
    assert own.name("usb-stick") == "USB-флешка"
    assert own.name("keys") == "ключі"
    assert own.describe([Detection("my-cup", 0.7, 0.5, None)], settings()) == "Мабуть, моя чашка прямо."
    # The starter library has English names, only an own class keeps the name its owner gave it.
    assert Phrases("en", names).name("keys") == "keys"
    assert Phrases("en", names).name("my-cup") == "моя чашка"


def test_describes_direction_distance_and_certainty_in_words():
    text = UK.describe([Detection("keys", 0.95, 0.1, 1.24), Detection("cup", 0.7, 0.5, None)], settings())

    assert text == "Ключі ліворуч, 1,0 метра. Мабуть, чашка прямо."


def test_low_certainty_says_maybe_and_percent_format_says_numbers():
    assert UK.describe([Detection("cup", 0.55, 0.9, None)], settings()) == "Можливо, чашка праворуч."
    assert UK.describe([Detection("cup", 0.55, 0.9, None)], settings(uncertainty="percent")) == "Чашка, 55 відсотків, праворуч."


def test_clock_direction():
    assert UK.describe([Detection("door", 0.9, 0.95, 3.0)], settings(direction="clock")) == "Двері на 1 годині, 3,0 метра."
    assert UK.describe([Detection("door", 0.9, 0.5, None)], settings(direction="clock")) == "Двері на 12 годині."


def test_skips_uncertain_and_inactive_classes_and_says_when_nothing_is_seen():
    s = settings(threshold=0.6, active_classes=("keys",))

    assert UK.describe([Detection("cup", 0.9, 0.5, None), Detection("keys", 0.5, 0.5, None)], s) == "Нічого не бачу."


def test_names_at_most_three_things_most_certain_first():
    found = [Detection(k, c, 0.5, None) for k, c in [("cup", 0.9), ("door", 0.95), ("bag", 0.92), ("plate", 0.91)]]

    assert UK.describe(found, settings()) == "Двері прямо. Сумка прямо. Тарілка прямо."


def test_find_one_class():
    found = [Detection("keys", 0.9, 0.2, 0.8), Detection("keys", 0.6, 0.8, None)]

    assert UK.find("keys", found, settings()) == "Ключі ліворуч, 1,0 метра."
    assert UK.find("wallet", found, settings()) == "Гаманець не бачу."


def test_english():
    en = Phrases("en")
    assert en.describe([Detection("keys", 0.7, 0.9, 2.0)], settings(language="en")) == "Probably keys on the right, 2.0 meters."


def test_both_languages_say_the_same_things_with_the_same_values():
    def values(text: str) -> set[str]:
        return {field for _, field, _, _ in Formatter().parse(text) if field}

    assert TEXTS["uk"].keys() == TEXTS["en"].keys()
    assert {key: values(text) for key, text in TEXTS["uk"].items() if key != "percent"} == {
        key: values(text) for key, text in TEXTS["en"].items() if key != "percent"
    }
