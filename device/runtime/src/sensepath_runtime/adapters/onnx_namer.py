"""The package's ``specialists/own-things.onnx`` as the eyes of the namer; its head lies in the metadata of ``detector.onnx``."""

from __future__ import annotations

from pathlib import Path

from ..namer import Head, Namer
from ..package import NamerModel


def open_namer(model: NamerModel, detector: Path, labels: tuple[str, ...]) -> Namer:
    import onnxruntime

    def open_session(path: Path) -> onnxruntime.InferenceSession:
        return onnxruntime.InferenceSession(str(path), providers=["CPUExecutionProvider"])

    head = Head.from_json(open_session(detector).get_modelmeta().custom_metadata_map[Head.KEY], labels)
    session = open_session(model.path)
    name = session.get_inputs()[0].name
    return Namer(lambda pictures: session.run(None, {name: pictures})[0], model.input_size, head)
