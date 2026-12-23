# The model everyone starts with

`model.onnx` (YOLOX-Tiny, 416×416) was trained by the same `YoloxTrainer` that ml-worker uses, from the COCO weights of
YOLOX (Apache-2.0), on the ready-made dataset (`service/catalog/starter/`) and 3086 photos more. `model.json` has its labels, the
number of epochs and its quality on the photos kept for validation (`evaluation`: the counts for every class). `StarterModelImport` publishes both.

12 epochs on a CPU. The other photos are from Open Images V7, COCO and LVIS, all under CC BY 2.0. They are not in the repository:
`extra-photos.txt` lists them, for those of COCO with their address on Flickr. None is a validation photo of the ready-made dataset.

| | the model before (only the ready-made dataset) | this one |
| --- | --- | --- |
| mAP50 / mAP50-95 on the 83 validation photos | 0.70 / 0.46 | 0.72 / 0.51 |
| finds of their 135 objects at 0.5, from where the device speaks | 83 (61 %) | 84 (62 %) |
| right of what it names there | 85 % | 82 % |
| names the right kind on a frame filmed by a blind person (1070 frames, ORBIT-India) | 4 % | 12 % |

The last row is closest to life, and it is low: bottles 34 %, phones 29 %, remote controls 20 %, cups 15 %, but glasses,
headphones and wallets are almost never named there. On the validation photos doors (4 of 11), keys (2 of 7) and glasses (5 of
11, before 9) are the worst. A person's own photos help more than anything here.

The table is about the detector alone. Since then `model.onnx` also has a head for the model that names things
([README of ml-worker](../../ml-worker/README.md), "The model that names"), fitted on the same training photos. `model.json` has the
quality of the two together: mAP50 0.75, finds 94 of the 135 objects (70 %), 76 % right of what it names.

**Keys and wallets.** Only 40 different photos of keys and 55 of wallets stand against 450 to 580 of a common kind. On 53 further
photos that no model has seen (21 keys, 39 wallets, not in the repository) the detector alone finds 1 of the keys at 0.5 and the one before it 4; with the head it is
8, with 5 wrong ones, and 26 of the wallets instead of 14.

`model.blob` is the same model compiled for the chip of the OAK-D (OpenVINO 2022.1, half precision, 6 shaves), so the
first package already has a model for the camera. `compile-blob.sh` makes it from `model.onnx` in Docker, without the camera
and without Luxonis' online compiler. Checked without a camera: DepthAI 2 reads the file (416×416 bytes in, 3549×18
out), and on 20 photos of the dataset the half-precision model that it is compiled from finds the same best object as
`model.onnx` on each, with a certainty that differs by 0.005 at most. Not yet run on a real OAK-D.

## Replacing it

Train the ready-made dataset on the site as an admin and publish it, or put another `model.onnx` with its
`model.json` (labels and epochs) here (a training already puts the head into it), run `compile-blob.sh` and, in `service/ml-worker`, measure it:

```bash
uv run --extra train python -m sensepath_ml_worker.evaluate ../training/starter ../catalog/starter
```

This writes the metrics into `model.json`. They mean something only if the model did not learn from the validation photos
(`validation_ids` in ml-worker). The labels must be exactly the classes of the dataset, sorted by key;
otherwise it is not added.
