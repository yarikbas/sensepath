# The model everyone starts with

`model.onnx` (YOLOX-Tiny, 416×416) was trained on the ready-made dataset (`service/catalog/starter/`) by the same
`YoloxTrainer` that ml-worker uses, from the COCO weights of YOLOX (Apache-2.0). `model.json` has its labels, the
number of epochs and its quality on the photos kept for validation. `StarterModelImport` publishes both.

There is no `.blob` here: it needs Luxonis' online compiler. A training on a connected computer makes one, so an admin
who trains the ready-made dataset there and publishes the result gives everyone a model for the OAK-D.

## Replacing it

Train the ready-made dataset on the site as an admin and publish it, or put another `model.onnx` with its
`model.json` here. The labels must be exactly the classes of the dataset, sorted by key; otherwise it is not added.
