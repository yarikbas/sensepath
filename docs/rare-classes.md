# Training on classes with few photos: position for discussion

Not to be merged. Round 2. The detector is YOLOX-Tiny, 416x416, 13 household classes, for an OAK-D S2; training runs on a GTX 1050 or a CPU.

## Taken over from round 1, with what we measured since

1. **Working point apart from quality.** Test: 53 photos no model has seen plus the 83 validation photos, together 28 keys and 41 wallets. At equal
   numbers of wrong finds (1, 5, 10) the model before PR 98 finds 3, 5, 8 keys, the present one 3, 4, 10. So the 3086 photos of other
   things did not make keys worse; they made the model less certain. "PR 98 broke keys" is withdrawn.
2. **Kinds of misses** without a filter by overlap (present model, the 53 photos, certainty 0.5). Keys, 21: found 1; right kind but a loose box 1; a
   thing is seen but named otherwise 4; a box is there with low objectness 15, and in 8 of those 15 another class is on top too. Wallets, 39: 14, 1, 4, 20 (18).
   So objectness and class are both weak. "The class is rarely what fails" is withdrawn.
3. **Missing labels, by eye.** 120 random photos of the 3086: no certain unlabelled key, one or two doubtful, seen at reduced
   size. About one photo in eight lacks a label of a common thing (plate, phone, bag, cup, table, door). So repairing labels should help
   the common classes, and keys little. It drops from second place. The teacher's own misses are to be measured on such a sample.
   Some labels are wrong for our use: car doors are "door", swimming goggles "glasses", paint cans "bottle".
4. **Size after augmentation** (mosaic and scaling as in `_TinyExp`, CPU). Keys from LVIS: median 21 pixels, 9 % of 65 or more. Keys of the ready-made
   dataset: 121 and 80 %. Keys in the test: nearly all 65-290. Small ones do teach something (1902.07296), but not this size.
5. Test groups by person, thing and video; photos without the thing in the test; a fixed final test apart from the photos that choose thresholds.
6. Repeat factor: r(c) = max(1, sqrt(t / f(c))), f the geometric mean of the shares of photos and of boxes, on different photos; t to be tried so that
   keys get 2, 3 and 4 in all (not on top of the six).
7. Focal loss on objectness is a hypothesis of its own. Against it: YOLOv3, which also has separate objectness, lost about 2 points of mAP (1804.02767).
8. The five-epoch pair is a pilot, not a verdict.
9. Training the head alone on balanced real examples goes into the trials (TFA, 2003.06957).

## New measurement: let a second model name the thing

The packages already carry DINOv2 ViT-S/14 (Apache-2.0) to tell own things apart. Trial: the present detector only proposes places
(objectness from 0.03, at most 12 a photo); a balanced logistic regression on frozen DINOv2 features of the cut-out names it. It learnt on 70 cut-outs a class from the training
photos (35 keys and 46 wallets, each four times with shifts) and on 483 proposals that are nothing. No photo of the test was used.

| the same proposals, 136 photos | mAP50 of 13 classes | keys: AP, found at 1/3/5/10 wrong | wallets: AP, found at 1/3/5/10 wrong |
| --- | --- | --- | --- |
| detector alone | 0.673 | 0.31; 3, 3, 4, 9 | 0.50; 15, 17, 17, 18 |
| DINOv2 alone | 0.541 | 0.26; 2, 3, 4, 7 | 0.55; 2, 9, 11, 19 |
| DINOv2 x root of objectness | 0.722 | 0.25; 2, 2, 2, 7 | 0.72; 17, 19, 21, 28 |
| mean of both | 0.736 | 0.32; 3, 7, 7, 7 | 0.65; 16, 17, 20, 24 |

The detector proposes 20 of the 28 keys and 39 of the 41 wallets at all, so 8 keys cannot be saved this way. The way to join the scores was looked at
on the test itself, so expect less.

## The order now

1. The test (point 5), with photos of our own. For university research the owner also allows photo sets for research only: LVIS has 195 photos with
   keys and 113 with wallets in its training part, whatever their licence (23 and 21 are free). They stay outside the repository, and a model trained on them is marked.
2. The second model names what the detector proposes; the detector keeps its own certainty in the mean.
3. Copy-paste of cut-out keys and wallets (running: a control and copy-paste).
4. New real photos of rare things near the camera: our own, then the research-only sets, then what the teacher finds in unlabelled free photos.
5. The head alone on balanced real examples; mild repeats by the formula.
6. Label repair for the common classes, and wrong kinds of door, glasses and bottle taken out.
7. Blur, crop and light as in photos of blind people.
8. Generated photos; focal loss on objectness; class weights.
