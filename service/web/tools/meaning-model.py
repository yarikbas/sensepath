# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "onnx"]
# ///
"""Makes public/voice/ from multilingual-e5-small (MIT, https://huggingface.co/intfloat/multilingual-e5-small).

The model knows 250 000 pieces of words of a hundred languages. The site needs the Ukrainian ones, so
only their rows are kept: 118 MB become 31, and the vectors of Ukrainian phrases stay the same.

Download `onnx/model_qint8_avx512_vnni.onnx` and `onnx/tokenizer.json` of revision
614241f622f53c4eeff9890bdc4f31cfecc418b3 into one folder, then:

    uv run tools/meaning-model.py <folder> public/voice
"""

import hashlib
import json
import re
import sys
from pathlib import Path

import onnx
from onnx import numpy_helper

HASHES = {
    "model_qint8_avx512_vnni.onnx": "dd476dd0c2514e9b9be83aeb3853fac0763e0bdf4a71645407587d77c48a2d88",
    "tokenizer.json": "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39",
}
EMBEDDINGS = "embeddings.word_embeddings.weight_quantized"
SPECIAL = 4  # <s>, <pad>, </s>, <unk>
# The model was trained with "query: " in front of every phrase; these are its pieces.
PREFIX = {"▁que", "ry", ":"}
UKRAINIAN = re.compile(r"▁?(?:[абвгґдеєжзиіїйклмнопрстуфхцчшщьюя'’]*|[0-9]*|[a-z])")

source, target = Path(sys.argv[1]), Path(sys.argv[2])
for name, expected in HASHES.items():
    actual = hashlib.sha256((source / name).read_bytes()).hexdigest()
    if actual != expected:
        sys.exit(f"{name} is another file: {actual}")

vocabulary = json.loads((source / "tokenizer.json").read_text(encoding="utf-8"))["model"]["vocab"]
kept = [
    index
    for index, (piece, _) in enumerate(vocabulary)
    if index < SPECIAL or piece in PREFIX or UKRAINIAN.fullmatch(piece)
]
model = onnx.load(source / "model_qint8_avx512_vnni.onnx")
for weights in model.graph.initializer:
    if weights.name == EMBEDDINGS:
        weights.CopyFrom(numpy_helper.from_array(numpy_helper.to_array(weights)[kept], weights.name))

onnx.save(model, target / "meaning.onnx")
pieces = [[vocabulary[index][0], round(vocabulary[index][1], 3)] for index in kept]
(target / "meaning-pieces.json").write_text(
    json.dumps(pieces, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
)
print(f"{len(kept)} of {len(vocabulary)} pieces kept")
