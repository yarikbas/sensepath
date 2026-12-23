import json
import weakref

import numpy as np
from helpers import install_package
from PIL import Image
from test_runtime import FakeCamera, FakeSpeaker

from sensepath_runtime.package import load_current
from sensepath_runtime.personal import ColorHistogramEmbedder, PersonalItems, read_image
from sensepath_runtime.ports import Detection
from sensepath_runtime.runtime import Runtime

RED = (200, 30, 30)
BLUE = (30, 40, 200)


def picture(color: tuple[int, int, int], noise: int = 0, seed: int = 0) -> np.ndarray:
    rng = np.random.default_rng(seed)
    image = np.full((64, 64, 3), color, dtype=np.int16)
    image += rng.integers(-noise, noise + 1, size=image.shape, dtype=np.int16) if noise else 0
    return np.clip(image, 0, 255).astype(np.uint8)


def add_personal(folder, items):
    """items: (id, name, class, [colors]) -> writes personal.json and jpg photos like the packager."""
    listed = []
    for item_id, name, class_key, colors in items:
        (folder / "personal" / item_id).mkdir(parents=True)
        photos = []
        for n, color in enumerate(colors, start=1):
            path = f"personal/{item_id}/{n}.jpg"
            Image.fromarray(picture(color, noise=10, seed=n)).save(folder / path)
            photos.append(path)
        listed.append({"id": item_id, "name": name, "classKey": class_key, "photos": photos})
    (folder / "personal.json").write_text(json.dumps(listed, ensure_ascii=False), encoding="utf-8")
    manifest = json.loads((folder / "manifest.json").read_text())
    manifest["personal"] = "personal.json"
    (folder / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")


def test_same_colours_are_close_and_different_ones_far():
    embed = ColorHistogramEmbedder()
    red, red2, blue = embed(picture(RED)), embed(picture(RED, noise=15, seed=3)), embed(picture(BLUE))

    assert float(red @ red2) > 0.8
    assert float(red @ blue) < 0.3
    assert abs(float(np.linalg.norm(red)) - 1) < 1e-6


def test_read_image_gives_rgb(tmp_path):
    Image.fromarray(picture(RED)).convert("L").save(tmp_path / "grey.png")
    assert read_image(tmp_path / "grey.png").shape == (64, 64, 3)


def test_the_package_lists_personal_items(tmp_path):
    folder = install_package(tmp_path)
    add_personal(folder, [("i1", "мої ключі", "keys", [RED, RED, RED])])

    package = load_current(tmp_path)

    assert package.personal_path == folder / "personal.json"
    items = PersonalItems.load(package.personal_path, ColorHistogramEmbedder())
    assert [(i.name, i.class_key, len(i.vectors)) for i in items.items] == [("мої ключі", "keys", 3)]


def test_only_a_matching_object_of_the_same_class_gets_the_personal_name(tmp_path):
    folder = install_package(tmp_path)
    add_personal(folder, [("i1", "мої ключі", "keys", [RED, RED, RED])])
    items = PersonalItems.load(load_current(tmp_path).personal_path, ColorHistogramEmbedder())

    mine = Detection("keys", 0.9, 0.5, None, crop=picture(RED, noise=12, seed=7))
    other = Detection("keys", 0.9, 0.2, None, crop=picture(BLUE))
    no_crop = Detection("keys", 0.9, 0.8, None)
    cup = Detection("uah-500", 0.9, 0.5, None, crop=picture(RED))

    named = items.identify([mine, other, no_crop, cup])

    assert [d.name for d in named] == ["мої ключі", None, None, None]


def test_one_item_names_only_the_best_match(tmp_path):
    folder = install_package(tmp_path)
    add_personal(folder, [("i1", "мої ключі", "keys", [RED, RED, RED])])
    items = PersonalItems.load(load_current(tmp_path).personal_path, ColorHistogramEmbedder())

    close = Detection("keys", 0.9, 0.5, None, crop=picture(RED, noise=5, seed=1))
    farther = Detection("keys", 0.9, 0.1, None, crop=picture(RED, noise=40, seed=2))

    assert [d.name for d in items.identify([farther, close])] == [None, "мої ключі"]


def test_the_runtime_says_my_keys(tmp_path):
    folder = install_package(tmp_path)
    add_personal(folder, [("i1", "мої ключі", "keys", [RED, RED, RED])])
    package = load_current(tmp_path)
    camera, speaker = FakeCamera(), FakeSpeaker()
    runtime = Runtime(
        package, camera, speaker, None, tmp_path, personal=PersonalItems.load(package.personal_path, ColorHistogramEmbedder())
    )
    camera.seen = [Detection("keys", 0.95, 0.5, None, crop=picture(RED, noise=8, seed=4))]

    runtime.gesture("down")
    runtime.gesture("center")

    assert speaker.said[-1] == "Мої ключі прямо."


def test_without_personal_items_nothing_changes(tmp_path):
    install_package(tmp_path)
    assert load_current(tmp_path).personal_path is None
    assert PersonalItems.empty().identify([Detection("keys", 0.9, 0.5, None)])[0].name is None


def test_a_crop_is_cut_from_a_bgr_frame_as_rgb():
    from sensepath_runtime.personal import crop_rgb

    frame = np.zeros((10, 10, 3), dtype=np.uint8)
    frame[2:5, 3:7] = (255, 0, 0)  # blue in BGR

    crop = crop_rgb(frame, (3, 2, 7, 5))

    assert crop.shape == (3, 4, 3)
    assert tuple(crop[0, 0]) == (0, 0, 255)
    assert crop_rgb(frame, (8, 8, 8, 9)) is None
    assert crop_rgb(frame, (-5, -5, 20, 20)).shape == (10, 10, 3)


def small_red_on_grey() -> np.ndarray:
    """A reference photo as people take them: the item fills a ninth of the picture, the rest is a table."""
    image = picture((210, 208, 204), noise=4)
    image[22:43, 22:43] = RED
    return image


def test_a_reference_photo_is_compared_by_the_item_not_by_the_table_around_it(tmp_path):
    folder = install_package(tmp_path)
    add_personal(folder, [("i1", "мої ключі", "keys", [RED])])
    Image.fromarray(small_red_on_grey()).save(folder / "personal/i1/1.jpg", quality=95)
    personal_json = load_current(tmp_path).personal_path
    asked = []

    def find_item(image, class_key):
        asked.append(class_key)
        return image[22:43, 22:43]

    mine = Detection("keys", 0.9, 0.5, None, crop=picture(RED, noise=8, seed=4))
    whole = PersonalItems.load(personal_json, ColorHistogramEmbedder())
    cropped = PersonalItems.load(personal_json, ColorHistogramEmbedder(), find_item)

    assert whole.identify([mine])[0].name is None
    assert cropped.identify([mine])[0].name == "мої ключі"
    assert asked == ["keys"]


def test_photos_without_a_found_item_are_left_out_when_others_have_it(tmp_path):
    folder = install_package(tmp_path)
    add_personal(folder, [("i1", "мої ключі", "keys", [RED, BLUE])])

    def find_item(image, _):
        return image if image[0, 0, 0] > 128 else None  # nothing found on the blue photo

    items = PersonalItems.load(load_current(tmp_path).personal_path, ColorHistogramEmbedder(), find_item)

    assert len(items.items[0].vectors) == 1
    assert items.identify([Detection("keys", 0.9, 0.5, None, crop=picture(BLUE))])[0].name is None


def test_whole_photos_are_used_when_the_item_is_found_on_none(tmp_path):
    folder = install_package(tmp_path)
    add_personal(folder, [("i1", "мої ключі", "keys", [RED, RED, RED])])

    items = PersonalItems.load(load_current(tmp_path).personal_path, ColorHistogramEmbedder(), lambda *_: None)

    assert len(items.items[0].vectors) == 3


def test_large_photos_are_not_kept_in_memory(tmp_path):
    folder = install_package(tmp_path)
    add_personal(folder, [("i1", "мої ключі", "keys", [RED, RED, RED])])
    seen = []

    def find_item(image, _):
        assert all(photo() is None for photo in seen)
        seen.append(weakref.ref(image))
        return image[:10, :10].copy()

    PersonalItems.load(load_current(tmp_path).personal_path, ColorHistogramEmbedder(), find_item)

    assert len(seen) == 3
