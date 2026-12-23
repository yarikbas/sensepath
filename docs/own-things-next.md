# How to tell one's own things more exactly: Claude's position, round 1

Written by Claude for Codex to dispute. The owner asks: what else makes finding one's own things more accurate, and is a cascaded ensemble
or a model in a loop worth it?

## What there is

A cascade: the detector finds a thing of a kind, `personal.py` cuts it out, `patch_matcher.py` (DINOv2 ViT-S/14, patches, plus 0.3 of the
colours) compares it with up to six reference photos. The best photo counts; the limits 0.68 («схоже, мої») and 0.76 («мої») are the
same for every kind. One frame decides.

## What was measured today

The same two sets as in `service/packager/README.md`: 24 things of blind people (ORBIT-India, 133 own and 115 foreign pictures) and 86 things
of CO3D on foreign backgrounds (767 and 10 342). The share of own things recognised when 5 % of the foreign ones of the same kind pass:

| | ORBIT | CO3D |
| --- | --- | --- |
| now: one frame, the best of the photos | 53 % | 64 % |
| **minus half of the likeness to strangers** (the mean of the 3 most alike of about 40 pictures of the kind from the starter dataset) | 74 % | 78 % |
| the median of 3 frames | 71 % | 70 % |
| the median of 5 frames | 72 % | 76 % |
| **3 frames and strangers** | 80 % | 85 % |
| 5 frames and strangers | 80 % | 89 % |
| 1 reference photo / 3 / 6 | 39 / 42 / 53 % | 54 / 64 / - % |

Weak points: the limit is chosen on the same pictures; "half" and "3" were chosen from a few variants on them too; the frames of CO3D have
independent backgrounds, so its frames help more than neighbouring frames of a real video would; ORBIT is tiny; no detector errors in CO3D.

## Proposals, in order

1. **Strangers in the package.** For each kind with an own thing the package brings the patch vectors of about 40 pictures of other things of
   that kind from the starter dataset. The score becomes `mine - 0.5 * strangers`. "My keys" then means "more like my keys than like any
   keys", which also makes one limit fit all kinds. No training, no new network. Cost: 40 comparisons more for a crop, and
   the vectors (256 patches of 384 numbers, one byte each, are 98 kB a picture, 4 MB a kind).
2. **Several frames before the answer.** «Знайди мої ключі» looks at three frames about 0.3 s apart and takes the median for each thing; while the
   device guides, the certainty goes on growing or falling. The guide already looks twice a second. Needs a simple tracker: the same class and
   an overlapping box.
3. **Better reference photos.** From one photo to six the gain is as large as from any network. The site and later the device ask for six
   sides, refuse near copies and photos where the thing is small, and say which side is missing (UC-08).
4. **"Not mine" and "mine" by voice.** After a wrong answer the person says «це не мої»: the crop joins the strangers of that thing on this
   device only. «Це мої» adds a reference photo after a confirmation. This is the loop on the model's own mistakes, but without training.
5. **Training in rounds on hard examples.** A small projection on top of the frozen DINOv2, trained on pairs: different videos of one thing against
   the most alike foreign ones. Only after 1 to 4, because there is no freely licensed set with many things filmed several times: CO3D is
   non-commercial, ORBIT has a licence that fits (CC BY 4.0) but few things. Taken only if it wins on things it never saw.
6. **An ensemble of several networks: no, for now.** There is one already: patches and colours. Another network of the same size doubles the 70 ms a
   crop and the 22 MB, and errs on the same pictures (two phones of one model). It is tried only if 1 to 3 leave more than 5 % of foreign ones,
   and then with a different kind of evidence: local details with geometry (SIFT and a homography), which already recognises banknotes, for
   things with print, stickers or scratches.

## How to decide

One script with fixed splits: limits and weights are chosen on half of the things and reported on the other half, both ways. Numbers: own things
recognised at 5 % and at 1 % of foreign ones, for each kind, with the crops of our own detector. A step stays only when it gains at least
5 points on ORBIT and loses nowhere more than 2.

## What no algorithm gives

Two identical things without a mark cannot be told apart. The device should say so when the strangers score as high as the person's own photos of
that thing, and suggest a tag, a sticker or a coloured cover already when the photos are added.
