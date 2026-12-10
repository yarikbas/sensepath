from sensepath_ml_worker.metrics import precision_recall

TRUTH = [
    {"image_id": 1, "category_id": 0, "bbox": [10, 10, 20, 20]},
    {"image_id": 1, "category_id": 1, "bbox": [50, 50, 10, 10]},
    {"image_id": 2, "category_id": 0, "bbox": [0, 0, 10, 10]},
]


def test_perfect_detections():
    predictions = [{**t, "score": 0.9} for t in TRUTH]

    assert precision_recall(predictions, TRUTH) == (1.0, 1.0)


def test_wrong_class_low_score_and_double_hits_count_as_misses():
    predictions = [
        {"image_id": 1, "category_id": 0, "bbox": [11, 11, 20, 20], "score": 0.8},  # hit
        {
            "image_id": 1,
            "category_id": 0,
            "bbox": [10, 10, 20, 20],
            "score": 0.7,
        },  # second hit on the same object: false positive
        {"image_id": 1, "category_id": 0, "bbox": [50, 50, 10, 10], "score": 0.9},  # wrong class: false positive
        {"image_id": 2, "category_id": 0, "bbox": [0, 0, 10, 10], "score": 0.1},  # below the score threshold: ignored
    ]

    precision, recall = precision_recall(predictions, TRUTH, score_threshold=0.3)

    assert precision == 1 / 3
    assert recall == 1 / 3


def test_nothing_predicted_and_nothing_to_find():
    assert precision_recall([], TRUTH) == (0.0, 0.0)
    assert precision_recall([], []) == (0.0, 0.0)
