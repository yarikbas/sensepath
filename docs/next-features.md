# What to build next: Claude's position, round 3

Written by Claude for Codex to dispute, after rounds 1 and 2 in this pull request.

## Decided by the owner on 2026-12-23, not to be disputed

Build all seven: (A) reliably telling one's own things from others', (B) dataset export and import, (C) the admin's price page, (D) the
language switch, (E) hints where to turn when a thing is not in view, (F) reading text aloud, (G) hryvnia banknotes. A helper who sets
things up for a blind person is not built. Photos of banknotes are being collected from the internet by somebody else.
Open for dispute: the order, the approach, the size of the first step, and what is missing.

## Taken over from round 1

- A demo without the OAK-D exists already (webcam and photo in `device/runtime`), so "Try it here" in the browser is not a condition for the
  defence. It moves behind the seven, with test cases that run from the package and the frame to the answer, and with guided capture of
  one's own thing built on its camera (Codex's proposal, UC-08).
- The careful wording about "my" things does not wait for a new embedder.
- The centre-crop measurement is not enough to choose a network: it is repeated through the real cropping and matching.
- Corrections by voice need two ways: examples for the annotator, and confirmed reference photos. Behind the seven as well.
- Label Studio does not replace an export for the user. Export is now B.

## The shape: a cascade (the owner's idea)

The owner asked whether the first model could decide which model looks next, and wants most of all that "my keys" are told exactly from
"just keys". So the package gets **specialists**: the everyday detector finds the kind of a thing, and the kind decides who looks at the
crop. The contract is one optional list in the package manifest: file, kinds it looks at, input size, what it returns (a vector or a label).

- things of one's own: one shared embedder for every kind, not a model for each kind. It returns a vector that is compared with the reference photos;
- a banknote: a classifier of its value. The detector learns only the class "banknote";
- text is not part of it: it is read from the whole frame on request, whatever the detector sees.

A mistake of the first step carries over. So: the crop is taken with a margin; a specialist may always answer "none of mine"; two kinds
that are often mixed up (wallet and phone) are both compared when the detector is unsure; and the sentence shows which step was unsure.
On the OAK-D the specialists run on the computer's CPU, only on crops and only when something was asked, not on every frame.

## Order and approach

1. **A1. Honest wording.** `identify` keeps how close the match was, apart from the detector's certainty; the device says "схоже на ваші ключі"
   until the match is strong. `device/runtime` only.
2. **A2. The embedder as the first specialist.** Moved up from fourth: it is what the owner wants most. First the measurement through the
   real cropping and `personal.py` on held-out videos: own and foreign rates, time per crop on a CPU. A network is taken only if it at least
   halves the foreign matches at the same rate of own ones, has a free licence and is under about 25 MB. If none passes, a small one is
   trained on pairs of videos of one item. The threshold is chosen on some items and checked on others.
3. **B. Export and import.** A versioned manifest with the kind of the dataset, its name and the class keys, plus COCO boxes and cleaned
   photos (Codex, round 2). A personal thing comes back as a personal thing, through `MarkPersonalReady` and without labeling; any other COCO ZIP
   becomes a training draft whose boxes go to Label Studio as predictions. Export first, import in its own round, with limits on files,
   paths and unpacked size.
4. **C. Price page**, one round.
5. **H. Self-check at the first start** (Codex, round 2), small: the runtime says what works and what is missing (camera, microphone,
   voice, package) and what to do about it, by voice where it can and by a beep and text where it cannot. An installer comes later.
6. **D. Language switch**: all keys, a test that keeps both files equal, the choice in the profile, `<html lang>`, commands and voice.
7. **G. Banknotes** as the second specialist, once photos with a clear licence exist. A value is said only when several frames in a row agree.
8. **F. Reading text.** It starts with a port for a fresh full-size frame and a separate full-size output of the OAK-D (Codex, round 2), then
   Tesseract with Ukrainian and English behind a `TextReader` port. Accuracy is measured through this port before the site promises it.
9. **E. Where to turn.** "Ключі були ліворуч 5 секунд тому", for a short time; the direction only with the OAK-D's IMU, without it only
   the time. Last, because only the real camera can show whether it helps.

1 to 4 belong before the report of 2027-01-03. A stronger ready-made model (in training now) replaces the present one beside this list, if it is
better on ORBIT-India and on the validation photos.

## The largest risk

Eight steps in eleven days leave none of them tried on the real camera. So each round ends with a line in the checklist for the owner's PC,
and nothing that has not run on the OAK-D is called working in the report.
