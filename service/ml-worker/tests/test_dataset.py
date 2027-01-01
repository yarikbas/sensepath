import json

import pytest
from helpers import jpeg, manifest_bytes

from sensepath_ml_worker.dataset import prepare_coco, validation_ids
from sensepath_ml_worker.manifest import parse_manifest


def test_manifest_keeps_label_order_and_boxes():
    m = parse_manifest(manifest_bytes())

    assert m.labels == ("uah-100", "uah-500")
    assert len(m.images) == 5
    box = m.images[1].boxes[0]
    assert (box.label, box.x, box.y, box.width, box.height) == ("uah-500", 0.25, 0.5, 0.5, 0.25)


def test_broken_manifest_is_refused():
    with pytest.raises(ValueError):
        parse_manifest(b'{"classes": []}')


def test_split_is_stable_and_never_leaves_a_side_empty():
    ids = [f"id-{i}" for i in range(50)]

    val = validation_ids(ids)

    assert val == validation_ids(list(reversed(ids)))
    assert 5 <= len(val) <= 15
    assert validation_ids(["a", "b"]) and len(validation_ids(["a", "b"])) == 1
    assert validation_ids(["only"]) == set()


def test_coco_files_have_pixel_boxes_and_classes_in_label_order(tmp_path):
    m = parse_manifest(manifest_bytes(with_sizes=False))
    photos = {img.key: jpeg() for img in m.images}

    prepared = prepare_coco(m, photos.__getitem__, tmp_path)

    assert prepared.labels == ("uah-100", "uah-500")
    assert prepared.train_count + prepared.val_count == 5
    assert prepared.val_count >= 1
    train = json.loads((tmp_path / "annotations" / "train.json").read_text())
    assert [c["name"] for c in sorted(train["categories"], key=lambda c: c["id"])] == ["uah-100", "uah-500"]
    first = train["images"][0]
    assert (first["width"], first["height"]) == (64, 48)  # read from the photo when the manifest has no size
    assert (tmp_path / "train2017" / first["file_name"]).exists()
    ann = next(a for a in train["annotations"] if a["image_id"] == first["id"])
    assert ann["bbox"] == [16.0, 24.0, 32.0, 12.0]
    assert ann["area"] == 384.0
    assert ann["category_id"] in (0, 1)


def test_photo_that_was_taken_out_of_the_dataset_meanwhile_is_left_out(tmp_path):
    m = parse_manifest(manifest_bytes())
    photos = {img.key: jpeg() for img in m.images[:2]}

    def fetch(key):
        if key not in photos:
            raise FileNotFoundError(key)
        return photos[key]

    prepared = prepare_coco(m, fetch, tmp_path)

    assert (prepared.train_count, prepared.val_count) == (1, 1)
    train = json.loads((tmp_path / "annotations" / "train.json").read_text())
    assert {a["image_id"] for a in train["annotations"]} == {i["id"] for i in train["images"]}


def test_class_whose_photos_are_all_gone_is_named(tmp_path):
    m = parse_manifest(manifest_bytes())
    gone = {img.key for img in m.images if img.boxes[0].label == "uah-500"}

    def fetch(key):
        if key in gone:
            raise FileNotFoundError(key)
        return jpeg()

    assert prepare_coco(m, fetch, tmp_path).lost_labels == ("uah-500",)


def test_dataset_without_a_single_photo_left_is_refused(tmp_path):
    def fetch(key):
        raise FileNotFoundError(key)

    with pytest.raises(ValueError, match="photos"):
        prepare_coco(parse_manifest(manifest_bytes()), fetch, tmp_path)


def test_box_with_a_label_outside_the_classes_is_refused(tmp_path):
    data = json.loads(manifest_bytes())
    data["images"][0]["boxes"][0]["label"] = "keys"
    m = parse_manifest(json.dumps(data).encode())

    with pytest.raises(ValueError, match="keys"):
        prepare_coco(m, lambda key: jpeg(), tmp_path)
