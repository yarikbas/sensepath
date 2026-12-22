# The model everyone starts with

`model.onnx` (YOLOX-Tiny, 416×416) was trained on the ready-made dataset (`service/catalog/starter/`) by the same
`YoloxTrainer` that ml-worker uses, from the COCO weights of YOLOX (Apache-2.0). `model.json` has its labels, the
number of epochs and its quality on the photos kept for validation. `StarterModelImport` publishes both.

60 epochs on a CPU. It was trained just before 7 of its 421 photos were taken out of the dataset (5 for their licence,
2 spoiled by a false face blur); the classes are the same.

On the 138 objects of the validation photos, with the default threshold of 0.5, it finds 84 (61 %), and 85 % of what it
names is right. Glasses, cups, remote controls and headphones come out best; doors (3 of 11) and wallets (1 of 3) worst.
More photos of those two would help most.

There is no `.blob` here: it needs Luxonis' online compiler. A training on a connected computer makes one, so an admin
who trains the ready-made dataset there and publishes the result gives everyone a model for the OAK-D.

## Replacing it

Train the ready-made dataset on the site as an admin and publish it, or put another `model.onnx` with its
`model.json` here. The labels must be exactly the classes of the dataset, sorted by key; otherwise it is not added.
