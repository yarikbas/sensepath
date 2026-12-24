# The model everyone starts with

`model.onnx` (YOLOX-Tiny, 416×416) was trained by the same `YoloxTrainer` that ml-worker uses, from the COCO weights of
YOLOX (Apache-2.0), on the ready-made dataset (`service/catalog/starter/`) and 3086 photos more. `model.json` has its labels, the
number of epochs and its quality on the photos kept for validation (`evaluation`: the counts for every class). `StarterModelImport` publishes both.

12 epochs on a CPU, then 5 more at a third of the learning rate with keys and wallets pasted into half of the photos: cut out of the
training photos with Segment Anything (Apache-2.0), turned, resized, lit like the place they land in. A piece of
another photo in the same outline is pasted, too, so that an edge alone means nothing. The other photos are from Open Images V7, COCO and LVIS, all
under CC BY 2.0. They are not in the repository: `extra-photos.txt` lists them, for those of COCO with their address on
Flickr. None is a validation photo of the ready-made dataset.

`model.onnx` also has a head for the model that names things ([README of ml-worker](../../ml-worker/README.md), "The model that
names"), fitted on the same training photos, and `model.json` has the quality of the two together.

| at 0.5, from where the device speaks | the first model, only the ready-made dataset | the detector alone | with the head |
| --- | --- | --- | --- |
| mAP50 / mAP50-95 on the 83 validation photos | 0.70 / 0.46 | 0.76 / 0.51 | 0.82 / 0.56 |
| finds of their 135 objects | 83 (61 %) | 85 (63 %) | 99 (73 %) |
| right of what it names there | 85 % | 84 % | 74 % |
| keys on 53 photos that no model has seen (21 of them) | 4, with 10 wrong | 4, with 2 wrong | 12, with 9 wrong |
| wallets there (39) | 15 | 20 | 27 |
| names the right kind on a frame filmed by a blind person (1070 frames, ORBIT-India) | 4 % | 9 % | 25 % |

The last row is closest to life, and it is low: bags 54 %, phones 47 %, bottles 42 %, keys 26 %, but headphones, glasses, remote controls
and wallets 10 % or less. On the validation photos tables (9 of 22), doors (6 of 11) and keys (4 of 7) are the worst. Only 40 different photos of keys and 55 of
wallets stand against 450 to 580 of a common kind. A person's own photos help more than anything here.

### On photos that nothing was chosen on

The variants were compared on the photos of the table, so its numbers flatter the model. On 471 other photos (LVIS validation, boxes
drawn by people, every thing of at least 0.4 % of the picture) it finds **38 % of 1278 things, and 88 % of what it names is right**:

| finds at least 40 % | 30 to 40 % | less |
| --- | --- | --- |
| glasses 54 %, phones 48 %, remote controls 44 %, tables 43 %, cups 43 %, bottles 42 %, plates 41 % | keys 35 %, bags 34 %, chairs 33 % | wallets 27 %, headphones 13 % |

LVIS has no doors. Of things over a tenth of the picture it names 58 %, of those under a hundredth 24 %. It mostly sees what it misses but is
not certain enough: 7 % of the things are never located, and only 1 % get a wrong name. At an equal number of wrong names neither
two input sizes together, nor a larger input, nor 24 places instead of 12 finds more. Another half of these photos is put aside for
the next model: it is measured there once, before it replaces this one.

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
