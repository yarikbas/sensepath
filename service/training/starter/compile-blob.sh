#!/usr/bin/env bash
# Compiles model.onnx for the chip of the OAK-D (RVC2) into model.blob, without the camera and without the
# online compiler of Luxonis. Needs Docker; the image of OpenVINO 2022.1, which still has the compiler for this chip, is about 8 GB.
set -euo pipefail
cd "$(dirname "$0")"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp model.onnx "$work/"
chmod 777 "$work"

docker run --rm --network none -v "$work:/work" -w /work openvino/ubuntu20_dev:2022.1.0 bash -c '
  set -e
  source /opt/intel/openvino_2022.1.0.643/setupvars.sh
  mo --input_model model.onnx --data_type FP16 --output_dir ir
  # Only compile: do not look for a connected camera to start.
  echo "MYRIAD_ENABLE_MX_BOOT NO" > no-camera.conf
  # The camera gives BGR bytes 0..255, the same the model was trained on. Shaves and slices: 6 of each, as in
  # ml-worker (blob.py); the camera and the stereo depth need the rest.
  "$INTEL_OPENVINO_DIR"/tools/compile_tool/compile_tool -m ir/model.xml -o model.blob -d MYRIAD -ip U8 \
    -VPU_NUMBER_OF_SHAVES 6 -VPU_NUMBER_OF_CMX_SLICES 6 -ov_api_1_0 -c no-camera.conf
'
install -m 644 "$work/model.blob" model.blob
ls -l model.blob
