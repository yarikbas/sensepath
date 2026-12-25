# ADR-0006: ML stack behind adapters

Status: accepted (2026-11-29)

## Decision
- Object detection: YOLOX (Apache-2.0), exported ONNX → OAK `.blob` (RVC2) for the Luxonis OAK-D S2.
- Personal items ("my keys" vs "mom's keys"): detector finds the class, an image-embedding model compares the crop with the user's reference photos (cosine similarity). New items need no retraining.
- OCR: ready models on the device: PaddleOCR's detector finds the lines, Tesseract reads them (changed 2026-12-23: PaddleOCR's own small multilingual reader knows no Cyrillic, and Tesseract alone finds little text on photos; numbers in `device/runtime/README.md`). Scene description: composed from detector output.
- Training runs in `ml-worker` through `IComputeProvider`; first adapter is a local worker on a GTX 1050 PC; cloud GPU providers later.
- Labeling through `ILabelingTool`; first adapter is Label Studio. (Since 25.12.2026 people draw the boxes on the site itself, and both are removed.)

## Alternatives
Ultralytics YOLOv8/11 — rejected: AGPL-3.0 is incompatible with a future closed product without a commercial licence.

## Consequences
Licences stay permissive; swapping models or providers touches only adapters.
