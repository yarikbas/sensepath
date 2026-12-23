# Training on classes with few photos: position for discussion

Not to be merged. The detector is YOLOX-Tiny, 416x416, 13 household classes, for an OAK-D S2; training runs on a GTX 1050 or a CPU.

## What we see

1. Different training photos: keys 40, wallets 55, most other classes 450-580. Photos with keys or wallets from the ready-made dataset
   were repeated six times, its others twice, 3086 extra ones once. The loss is that of YOLOX 0.3.0.
2. On 53 photos no model has seen (21 keys, 39 wallets), at certainty 0.5: the model before PR 98 finds 4 keys with 10 wrong
   ones, the present one 1 with 1 wrong; wallets 15 and 14. The 3086 photos of other things made keys worse.
3. For 17 of the 21 keys the present model's **objectness** is below 0.5 in every cell that overlaps the key by half. Only for 3 is
   objectness high and the class wrong. So the model mostly does not see that something is there.
4. YOLOX takes the class loss only on matched cells and the objectness loss on all. An object without a label is punished through
   objectness.
5. Extra photos cannot have every label. None of the 2055 from Open Images could get a label of keys or wallets (these classes were not
   mapped), none of the 1031 from COCO/LVIS a label of doors. For 1007 of the 1031, LVIS itself does not say whether there is a key.
   How many such objects there really are is being counted with a teacher model.
6. Keys in the 14 LVIS photos have a median side of 22 pixels at 416, those in the 26 photos of the ready-made dataset 143. Mosaic makes them
   smaller still. So about 26 photos teach what keys near a person look like.

## What we propose, in order

1. **A check that can tell methods apart.** At least 100 different keys and 100 wallets, never trained on, plus frames by blind people
   (ORBIT-India). Now 7 keys and 2 wallets in validation: one key is 14 points.
2. **Repair the labels** with an open-vocabulary teacher (Detic, Apache-2.0). Sure finds become boxes; doubtful ones an area where
   objectness is not punished. Soft Sampling: +3 mAP on Open Images (arXiv 1806.06986, two-stage). Background Recalibration Loss: mAP50 0.598 to
   0.662 on VOC with most labels missing (2002.05274, one-stage RetinaNet).
3. **Copy-paste** of cut-out keys and wallets at useful sizes, with pieces of other photos as decoys. +6.1 mask AP on rare
   LVIS classes (2012.07177); 10 % real plus synthetic 43.2 against 15.8 mAP (1708.01642, instances, not kinds).
4. **More real photos**, 200-300 of each kind: our own, those of volunteers, with consent. We expect this to give the most in the long run.
5. **Mild repeats**, at most 3-4 times, by the square-root rule (IRFS, 2305.08069).
6. **Blur, crop and light** changes like those in pictures by blind people (VizWiz-FewShot, 2207.11810: detectors do far worse there).
7. **Generated photos** (FLUX.2 klein 4B, Apache-2.0) only after copy-paste: X-Paste gains 1.7 mask AP on rare classes from generated
   over found pictures alone (2212.03863).
8. **Class weights, focal loss, calibration of scores** last. In a study on YOLOv5s sampling and weights lowered mAP by 0.6-0.9 while mosaic and mixup raised
   it (2403.07113); and fact 3 says that the class is rarely what fails.

## What is running now

Two trials of five epochs from the present weights with the same seed: a control, and the same with copy-paste on half of the
photos. Another trial repairs the labels. All are measured on the 53 photos, the 83 validation photos and ORBIT.
