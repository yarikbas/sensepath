import pytest
from helpers import install_package

from sensepath_runtime.package import NoPackageError, load_current


def test_loads_the_current_package(tmp_path):
    folder = install_package(tmp_path)

    package = load_current(tmp_path)

    assert package.package_id == "p1"
    assert package.labels == ("keys", "uah-500")
    assert package.settings.language == "uk"
    assert package.settings.threshold == 0.5
    assert package.settings.gesture_actions["center"] == "confirm"
    assert package.onnx_path == folder / "model" / "detector.onnx"
    assert package.blob_path is None
    assert (package.model_version, package.config_version) == (3, 2)


def test_loads_the_names_of_the_classes(tmp_path):
    install_package(tmp_path / "new", names={"my-cup": "Моя чашка"})
    install_package(tmp_path / "old")

    assert load_current(tmp_path / "new").names == {"my-cup": "Моя чашка"}
    assert load_current(tmp_path / "old").names == {}


def test_without_a_package_says_how_to_get_one(tmp_path):
    with pytest.raises(NoPackageError, match="sensepath-agent"):
        load_current(tmp_path)
