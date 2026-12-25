import json

import pytest
from helpers import jpeg

from sensepath_ml_worker.evaluate import main, starter_manifest
from sensepath_ml_worker.metrics import Confusion, Evaluation, evaluation_json


def starter(folder):
    photos = [
        {"id": f"p{n}", "file": f"{n}.jpg", "boxes": [{"label": "keys", "x": 0, "y": 0, "width": 0.5, "height": 0.5}]}
        for n in range(4)
    ]
    (folder / "photos").mkdir(parents=True)
    for photo in photos:
        (folder / "photos" / photo["file"]).write_bytes(jpeg())
    classes = [{"key": "keys", "name": "Ключі"}, {"key": "cup", "name": "Чашка"}]
    (folder / "starter.json").write_text(
        json.dumps({"id": "d", "name": "Речі", "classes": classes, "photos": photos}), encoding="utf-8"
    )


def test_the_ready_made_dataset_becomes_a_manifest_with_classes_in_label_order(tmp_path):
    starter(tmp_path / "data")

    manifest = starter_manifest(tmp_path / "data")

    assert manifest.labels == ("cup", "keys")
    assert (len(manifest.images), manifest.images[0].key, manifest.images[0].boxes[0].label) == (4, "0.jpg", "keys")


def test_json_has_the_names_the_training_service_reads():
    body = evaluation_json(Evaluation(0.5, 8, 0.4, (), (), (Confusion("cup", "keys", 2),)))

    assert list(body["confusions"]) == [{"label": "cup", "count": 2, "namedAs": "keys"}]


def test_a_model_for_other_classes_is_refused(tmp_path, monkeypatch):
    pytest.importorskip("yolox", reason="needs `uv sync --extra train`")
    starter(tmp_path / "data")
    (tmp_path / "model.json").write_text('{"labels": ["wallet"]}')
    monkeypatch.setattr("sys.argv", ["evaluate", str(tmp_path), str(tmp_path / "data")])

    with pytest.raises(SystemExit, match="other classes"):
        main()
