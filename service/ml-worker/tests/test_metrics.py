import pytest

from sensepath_ml_worker.metrics import SPEAKS_FROM, ClassQuality, Confusion, evaluate

LABELS = ["keys", "cup", "wallet"]
TRUTH = [
    {"image_id": 1, "category_id": 0, "bbox": [10, 10, 20, 20]},
    {"image_id": 1, "category_id": 1, "bbox": [50, 50, 10, 10]},
    {"image_id": 2, "category_id": 0, "bbox": [0, 0, 10, 10]},
]


def seen(image, category, bbox, score):
    return {"image_id": image, "category_id": category, "bbox": bbox, "score": score}


def check(predictions, truth=TRUTH):
    return evaluate(predictions, truth, LABELS, photos=2, map75=0.4, ap50=[0.9, 0.8, 0.0])


def test_perfect_detections():
    result = check([{**t, "score": 0.9} for t in TRUTH])

    assert result.classes == (
        ClassQuality("keys", 2, 2, 2, 0.9),
        ClassQuality("cup", 1, 1, 1, 0.8),
        ClassQuality("wallet", 0, 0, 0, 0.0),
    )
    assert (result.precision, result.recall) == (1.0, 1.0)
    assert (result.threshold, result.photos, result.map75, result.confusions) == (SPEAKS_FROM, 2, 0.4, ())


def test_counts_only_what_the_device_would_say():
    result = check(
        [
            seen(1, 0, [11, 11, 20, 20], 0.8),  # found
            seen(1, 0, [100, 100, 20, 20], 0.7),  # nothing is there
            seen(2, 0, [0, 0, 10, 10], 0.45),  # right, but the device keeps silent about it
        ]
    )

    assert result.classes[0] == ClassQuality("keys", objects=2, found=1, named=2, ap50=0.9)
    assert (result.precision, result.recall) == (1 / 2, 1 / 3)


def test_a_box_over_a_box_of_the_same_class_is_dropped_like_on_the_device():
    result = check([seen(1, 0, [10, 10, 20, 20], 0.8), seen(1, 0, [12, 12, 20, 20], 0.7)])

    assert result.classes[0].named == 1


def test_a_thing_called_by_another_name_is_a_confusion():
    result = check([seen(1, 0, [50, 50, 10, 10], 0.9), seen(2, 2, [0, 0, 10, 10], 0.6)])

    assert result.confusions == (Confusion("keys", "wallet", 1), Confusion("cup", "keys", 1))
    assert result.classes[1] == ClassQuality("cup", objects=1, found=0, named=0, ap50=0.8)


def test_a_found_thing_is_not_confused_even_when_a_second_name_was_said():
    result = check([seen(1, 1, [50, 50, 10, 10], 0.9), seen(1, 0, [50, 50, 10, 10], 0.6)])

    assert result.confusions == ()
    assert result.classes[0].named == 1  # still a wrong word


def test_curve_shows_what_another_certainty_would_give():
    result = check([seen(1, 0, [10, 10, 20, 20], 0.9), seen(2, 0, [0, 0, 10, 10], 0.45), seen(2, 1, [60, 60, 9, 9], 0.62)])

    curve = {point.threshold: (point.found, point.named) for point in result.curve}
    assert list(curve) == [0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95]
    assert (curve[0.3], curve[0.45], curve[0.5], curve[0.65], curve[0.95]) == ((2, 3), (2, 3), (1, 2), (1, 1), (0, 0))
    assert curve[SPEAKS_FROM] == (sum(c.found for c in result.classes), sum(c.named for c in result.classes))


@pytest.mark.parametrize("truth", [TRUTH, []])
def test_nothing_named_or_nothing_to_find(truth):
    result = check([], truth)

    assert (result.precision, result.recall) == (0.0, 0.0)
