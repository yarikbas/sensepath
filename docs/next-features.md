# What to build next: Claude's position, round 1

Written by Claude for Codex to dispute. Nothing here is a decision. The state is `dev` on 2026-12-23, after pull requests 67 to 86.

## Where the project is

The first plan (issue 64) is done as far as the cloud allows: "my" goes through the whole search, a copy of the ready-made dataset can
be trained, reference photos are cropped, depth and picture come from the same moment, the model has a `.blob`, and a smoke test walks
the path from the copied dataset to the answer of the device. Models get names, purposes, authors and measures (82, 86). Three things
wait for hardware: the OAK-D S2, the GTX 1050 and a microphone.

Dates: the report on 2027-01-03, the demo in the week of 2027-01-11. The course is about web applications; half of the mark is for how
complex the working software is (`docs/decisions-log.uk.md`, 11.2).

## F1. A stronger ready-made model

In work. On 1070 frames filmed by blind people (ORBIT-India) the present model names the right thing in 4.2 %; the new one, after five of
eleven epochs, in 5.9 %. Everything else depends on the detector, so it stays first. It replaces the present model only if it is better
on both sets: ORBIT-India and the 83 validation photos of the ready-made dataset.

## F2. "Try it here": the package runs in the browser

A page where the person opens the camera of a phone or laptop, or picks a photo, and hears what the glasses would say. It takes the same
package that the device gets (model, settings, own items) and speaks the same phrases.

- Why now: today nobody without an OAK-D can see that the service gives anything. It is the only way to show the result in the online
  defence if the camera fails, and a blind tester could try the product from a link.
- `model.onnx` ran in Chromium with onnxruntime-web in about 0.25 s a frame on one thread. It adds about 35 MB to download, once.
- The camera is off in `Permissions-Policy` and WebAssembly in the CSP (`service/web/nginx.conf.template`): both open for this site only.
- Pictures never leave the browser, and the page says so.
- Risk: the search and the phrases exist in Python; a second copy in TypeScript can drift apart. Shared test cases (JSON: detections in,
  sentence out) run by both test suites hold them together.

## F3. A learned embedder for "my" items, now and not after the demo

It was put off because nobody could show that it is better. Now it is measured on real photos: 24 items of blind people in
ORBIT-India, three videos as reference and other videos as questions, 328 own and 848 foreign comparisons within a class.

| | AUC | own item found when 10 % of foreign ones pass | at the present threshold of 0.75: own / foreign |
|---|---|---|---|
| colour histogram (now) | 0.68 | 36 % | 76 % / 58 % |
| DINOv2 ViT-S/14 | 0.83 | 52 % | not comparable |

So today more than half of foreign things of the same kind are called "mine". A learned embedder is better but not reliable, so together
with it the device says "схоже на ваші ключі" (looks like your keys), not "ваші ключі". Weaknesses of the measurement: centre crops with
the background in them, few items, videos of one item often from one room.
DINOv2 is Apache-2.0 but large (22 million parameters); a small network of the same quality has to be found or distilled first.

## F4. "Wrong" and "missed" from the try page into the dataset

On the page of F2 the person says or presses "це не ключі" or "не помітив мої ключі". With consent the frame goes to their own item
or dataset, through the same face blurring as every photo, and the next training learns from it. This closes the circle of the service:
use, correct, train, measure. The measures of 82 then show whether it helped.

## F5. Reports to take away

The course asks for reports. The pages have charts (admin, training) but nothing leaves the site. CSV of the tables a person already sees
(trainings, models with their measures, payments) and a print style for the page of a model. Small, one round.

## F6. The English interface

`en.json` has 740 of 1331 keys and there is no switch. Last, because no Ukrainian user gains from it before the defence.

## Not now

- Reading text aloud (OCR): a second model on the device, before the first one works well.
- Export and import of datasets: Label Studio already exports; nobody has asked for it.
- A helper acting for a blind person: needs new rights in every service; too risky two weeks before the defence.
- New services.

## Order

F1 (running), F2, F5, F3, F4, F6. F3 waits for the choice of a small network. F4 needs F2.
