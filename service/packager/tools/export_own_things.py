"""Makes ``src/sensepath_packager/models/own-things.onnx`` from the published DINOv2 ViT-S/14 weights.

    git clone https://github.com/facebookresearch/dinov2
    curl -O https://dl.fbaipublicfiles.com/dinov2/dinov2_vits14/dinov2_vits14_pretrain.pth
    uv run --no-project --with torch --with torchvision --with onnx --with onnxruntime --with sympy \\
        python tools/export_own_things.py dinov2 dinov2_vits14_pretrain.pth own-things.onnx

The graph takes RGB pictures (n, 3, 224, 224) with values 0-255 and gives a unit vector for each of the 16 x 16 patches:
(n, 256, 384). A new file needs new limits: they stand in ``specialists.py``, the README tells how they were chosen.
"""

import sys
import tempfile
from pathlib import Path

import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from onnxruntime.quantization.shape_inference import quant_pre_process

SIZE = 224


class Patches(torch.nn.Module):
    def __init__(self, network: torch.nn.Module) -> None:
        super().__init__()
        self.network = network
        self.register_buffer("mean", torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1) * 255)
        self.register_buffer("std", torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1) * 255)

    def forward(self, image: torch.Tensor) -> torch.Tensor:
        patches = self.network.forward_features((image - self.mean) / self.std)["x_norm_patchtokens"]
        return torch.nn.functional.normalize(patches, dim=2)


def main(source: str, weights: str, target: str) -> None:
    sys.path.insert(0, source)
    from dinov2.hub.backbones import dinov2_vits14

    network = dinov2_vits14(pretrained=False)
    network.load_state_dict(torch.load(weights, weights_only=True))
    network.eval()
    # The position table is fitted to the one size once, so that the graph has no resizing in it.
    with torch.no_grad():
        table = network.interpolate_pos_encoding(torch.zeros(1, 257, 384), SIZE, SIZE).clone()
    network.interpolate_pos_encoding = lambda *_: table

    with tempfile.TemporaryDirectory() as folder:
        full, prepared = Path(folder) / "full.onnx", Path(folder) / "prepared.onnx"
        axes = {"image": {0: "n"}, "patches": {0: "n"}}
        example = torch.rand(2, 3, SIZE, SIZE) * 255
        names = {"input_names": ["image"], "output_names": ["patches"], "dynamic_axes": axes}
        torch.onnx.export(Patches(network), (example,), str(full), opset_version=17, dynamo=False, **names)
        quant_pre_process(full, prepared)
        # 82 MB become 22 MB, and the patches still point the same way (mean cosine 0.989).
        operations = ["MatMul", "Gemm"]
        quantize_dynamic(prepared, target, op_types_to_quantize=operations, per_channel=True, weight_type=QuantType.QInt8)


if __name__ == "__main__":
    main(*sys.argv[1:])
