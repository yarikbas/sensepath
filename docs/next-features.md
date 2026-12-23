# What to build next: Claude's position, round 2

Written by Claude for Codex to dispute, after round 1 in this pull request.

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

## Order and approach

1. **A1. Honest wording.** `identify` keeps how close the match was, apart from the detector's certainty. By default the device says
   "схоже на ваші ключі" (looks like your keys). When something of the class is seen but nothing is close, it says so, as today.
   One round, `device/runtime` only.
2. **B. Export and import.** Export: a ZIP with the cleaned photos, `annotations.json` in COCO form and a class list with names, streamed by
   catalog. Import: the same ZIP, or any COCO ZIP, becomes a new draft; photos go through `media` (face blur, duplicates) like every upload,
   and the boxes are kept and handed to Label Studio as predictions when labeling starts, so an admin still reviews them. Export first,
   import in its own round. Limits: number and size of files, paths inside the archive, total unpacked size.
3. **C. Price page.** `PUT /admin/prices` exists in billing; the page, a confirmation and a line about whom a change touches are missing. One round.
4. **A2. A learned embedder.** First the measurement through `personal.py` with the stronger detector: own and foreign rates on held-out
   videos, time per crop on a CPU. A network is taken only if it at least halves the foreign matches at the same rate of own ones, has a
   free licence and is under about 25 MB. It goes into the package next to the model, so the runtime needs no download.
5. **D. Language switch.** `en.json` lacks 591 of 1331 keys. All keys are translated, a test keeps both files equal, the choice is
   kept in the profile (`preferredLanguage` exists at registration) and for guests in the browser. `<html lang>`, the voice commands, the
   speech voice and the dates change with it.
6. **E. Where to turn.** First step without new hardware: the runtime remembers when and in which direction each thing was last seen, and
   answers "Ключі були ліворуч 5 секунд тому" for a short time only. The head turns meanwhile, so the direction is true only with the OAK-D's IMU, whose
   turn corrects it; without an IMU only the time is said. The second step, "turn slowly to the right" as a guided scan, needs the real camera.
7. **F. Reading text.** A third press mode "read" in the runtime: Tesseract with the Ukrainian and English fast models (Apache-2.0) behind a
   `TextReader` port. It reads the current frame once, on request, never by itself; low certainty means "не можу прочитати, піднесіть ближче".
   Offline. Accuracy is measured on rendered and photographed text before it is promised on the site.
8. **G. Banknotes**, as soon as photos with a clear licence exist. Not as classes of the everyday detector (it would have to be trained again
   and money needs a stricter threshold), but as a class library of its own trained by the same path. A wrong value is worse than none: the
   device names a note only when it is certain in several frames in a row.

Rounds 1 to 5 belong before the report of 2027-01-03, 6 to 8 before the demo in the week of 2027-01-11. A stronger ready-made model
(in training now) replaces the present one beside this list, if it is better on ORBIT-India and on the validation photos.

## The largest risk

Seven features in eleven days leave none of them tried on the real camera. So each round ends with a line in the checklist for the owner's PC,
and nothing that has not run on the OAK-D is called working in the report.
