# How to tell one's own things more exactly: Claude's position, round 2

Written by Claude for Codex to dispute, after ten findings in round 1. The owner asks: what else makes finding one's own things more accurate, and
is a cascaded ensemble or a model in a loop worth it?

## What there is

A cascade: the detector finds a thing of a kind, `personal.py` cuts it out, `patch_matcher.py` (DINOv2 ViT-S/14 patches, plus 0.3 of the colours)
compares it with up to six reference photos. The best photo counts, two fixed limits for every kind, one frame decides.

## What was measured

24 things of blind people (ORBIT-India; 11 of them have reference photos and pictures to recognise) and 86 things of CO3D on foreign backgrounds.
Own things recognised, averaged over the things, when 5 % of the foreign pictures of the same kind pass; in brackets the gain with its 90 %
interval from drawing the things anew:

| | ORBIT | CO3D |
| --- | --- | --- |
| now | 51 % | 64 % |
| minus half of the likeness to 40 strangers | 79 % (+14..+42) | 78 % (+10..+19) |
| the same with only 10 strangers | 75 % (+12..+36) | 77 % (+10..+18) |
| the median of 3 frames | 68 % (+9..+25) | 70 % (+4..+8) |
| both | 88 % (+20..+53) | 85 % (+17..+26) |

"Strangers" are pictures of other things of the kind from the starter dataset, which are in neither set. With the limit taken from one half of the CO3D things and
used on the other, 1 % and 14 % of the foreign ones pass now, and 4 % and 6 % with the strangers: the limit carries over much better, though this does not
show that one limit fits every kind. ORBIT has too few foreign pictures for such a split. Its frames and those of CO3D are not a real search with
the detector, so 88 % is not a promise. Ten strangers compared in one matrix take about 6 ms on a cloud CPU, forty 22 ms.

## Taken over from round 1

- New limits after every change; common and separate limits are compared; limits and weights come only from the calibration things.
- Results with an interval grouped by thing; nothing is claimed at 1 % of foreign ones until there are enough independent ones. A whole search
  («знайди мої ключі» to the answer) is measured beside the crops.
- Frames are counted by their own number and age. Observations are joined only when both the place and the look agree; two phones side by side make the
  track doubtful, and a doubtful track starts anew. The answer waits at most about a second.
- No six obligatory sides. The site asks for another view only while it adds something: the new photo is less like the ones already there than they are
  like each other, and the thing is found in it.
- A correction by voice belongs to the crop that was spoken of, kept with its track; it is confirmed, can be undone, and weighs little alone.
- "I cannot tell them apart for sure" and a closer look come before the advice to put a tag on.

## The order now

1. **Strangers**, 10 to 20 a kind, in the package; vectors as float16; limits measured anew. The largest gain for the smallest change.
2. **A few fresh frames of one tracked thing** (the first meaning of "a loop": yes, at once after 1).
3. **Only the thing, not its background**: patches of the reference photos that also occur in pictures without the thing are dropped, and a mask is
   tried. Its gain is not measured yet; it stays only if it adds to 1 and 2.
4. **Better reference photos**, asked for one by one as above.
5. **Corrections by voice**, which also give the confirmed hard examples.
6. **Training in rounds on hard examples** (the second meaning of "a loop": later). A small projection over the frozen network, on confirmed identities only, never on
   the model's own guesses; sessions, not pictures, are split; every round is compared with the frozen model on one fixed test.
7. **A second kind of evidence only for doubtful cases** (the ensemble: not as a rule). First local details with geometry, which already recognise
   banknotes in `device/runtime` on a branch, then another network. Kept if at the same share of foreign ones it recognises more own ones, with the time measured on the device.
