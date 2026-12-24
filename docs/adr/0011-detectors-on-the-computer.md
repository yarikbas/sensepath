# ADR-0011: The device also runs detectors that need a computer

Status: accepted (2026-12-24). Refines ADR-0006 (object detection).

## Context
Small transformer detectors were compared with our YOLOX-Tiny on 471 photos that none of our models has seen, at the same number of wrong names. D-FINE-S, without any training of ours, finds 42 % of the things where our model finds 38 %. RF-DETR nano finds 56 % against 34 % on the 96 photos that no COCO model learned from. Taught on 36 photos of a user, RF-DETR nano reaches AP50 73 and 63 (kinds our model knows, kinds new to it), the training of the site 39 and 30, each in about 15 minutes on a processor.

The chip of the OAK-D S2 cannot run them: Luxonis documents RF-DETR for its newer RVC4 chip only. The device is a laptop with the camera for now, so its processor can.

## Decision
- A detector may describe itself in the metadata of its ONNX file (`sensepath.detector`). The runtime reads finished boxes by the contract in `ready_boxes.py`; a file without a description is a YOLOX as before. The manifest of a package with such a detector has format 2, so an older device refuses it and goes on with the package it has.
- YOLOX stays the default, and the only one the camera runs itself. A transformer replaces nothing until it has found the user's own keys at least as well on a laptop and on a real OAK-D, with the distance taken from the moment of the picture.
- A smaller int8 file is used only when no kind gets worse: the lower end of the paired 95 % interval is above −5 points for every kind. The first one measured fails on lamps.

## Alternatives
- Replace YOLOX now: nothing has been tried on the camera, and none of the transformers taught so far knows keys.
- Two detectors at once: 47 % on the same photos, but twice the work for every picture.
- A better chip: a newer camera of Luxonis would run them, but it is not the hardware of this project.

## Consequences
- Adding another kind of detector means one export and no change on the device.
- The processor is busier: 1.2 seconds a photo on the laptop with everything else running, so a search answers more slowly than with the camera's chip.
- D-FINE's weights learned from Objects365. Its authors warn that such weights may fall under that dataset's terms and should not be assumed cleared for commercial use. For the university work (coursework, thesis, demo) D-FINE is a full candidate next to RF-DETR (owner's decision, 2026-12-24); the ONNX file names its origin. Before a paid product it needs permission or a replacement, which the contract above makes one export.
