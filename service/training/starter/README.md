# The model everyone starts with

`model.onnx` (YOLOX-Tiny, 416×416) was trained on the ready-made dataset (`service/catalog/starter/`) by the same
`YoloxTrainer` that ml-worker uses, from the COCO weights of YOLOX (Apache-2.0). `model.json` has its labels, the
number of epochs and its quality on the photos kept for validation (`evaluation`: the counts for every class). `StarterModelImport` publishes both.

60 epochs on a CPU. It was trained just before 7 of its 421 photos were taken out of the dataset (5 for their licence,
2 spoiled by a false face blur); the classes are the same.

On the 135 objects of the 83 validation photos, at the certainty from which the device speaks (0.5), it finds 83 (61 %),
and 85 % of what it names is right. Glasses, cups and phones come out best; doors (3 of 11) and keys (3 of 7) worst.
These photos look like the ones it learned from, so expect less at home.

`model.blob` is the same model compiled for the chip of the OAK-D (OpenVINO 2022.1, half precision, 6 shaves), so the
first package already has a model for the camera. `compile-blob.sh` makes it from `model.onnx` in Docker, without the camera
and without Luxonis' online compiler. Checked without a camera: DepthAI 2 reads the file (416×416 bytes in, 3549×18
out), and on 20 photos of the dataset the half-precision model that it is compiled from finds the same best object as
`model.onnx` on each, with a certainty that differs by 0.013 at most. Not yet run on a real OAK-D.

## Replacing it

Train the ready-made dataset on the site as an admin and publish it, or put another `model.onnx` with its
`model.json` (labels and epochs) here, run `compile-blob.sh` and, in `service/ml-worker`, measure it:

```bash
uv run --extra train python -m sensepath_ml_worker.evaluate ../training/starter ../catalog/starter
```

This writes the metrics into `model.json`. They mean something only if the model did not learn from the validation photos
(`validation_ids` in ml-worker). The labels must be exactly the classes of the dataset, sorted by key;
otherwise it is not added.
