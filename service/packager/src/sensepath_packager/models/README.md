# own-things.onnx

DINOv2 ViT-S/14 by Meta AI, https://github.com/facebookresearch/dinov2, `dinov2_vits14_pretrain.pth`.
Copyright (c) Meta Platforms, Inc. and affiliates. Code and weights: Apache License 2.0
(https://www.apache.org/licenses/LICENSE-2.0).

Changed: the picture is normalised inside the graph, the output is the patches as unit vectors, the weights are int8
(`tools/export_own_things.py`). What it is for and how good it is: README of the packager, "The model for own things".
