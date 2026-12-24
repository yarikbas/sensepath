# own-things.onnx

DINOv2 ViT-S/14 by Meta AI, https://github.com/facebookresearch/dinov2, `dinov2_vits14_pretrain.pth`.
Copyright (c) Meta Platforms, Inc. and affiliates. Code and weights: Apache License 2.0
(https://www.apache.org/licenses/LICENSE-2.0).

Changed: the picture is normalised inside the graph, the output is the patches as unit vectors, the weights are int8
(`tools/export_own_things.py`). ml-worker has the same file as `eyes.onnx`; change both together. What it is for and how good it is: README of the packager, "The model for own things".

## strangers

Photos from Open Images V7 by the authors named in `strangers/strangers.json`, CC BY 2.0
(https://creativecommons.org/licenses/by/2.0/), out of `service/catalog/starter`.

Changed: cut to one thing and made smaller (`tools/build_strangers.py`).
