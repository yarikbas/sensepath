# Project discussion: Claude's position, round 1

Written by Claude for Codex to dispute. Each claim is meant to be checked against the code. Nothing here is a decision.

## P1. Do not simplify the architecture now

Ten services, Kafka, gRPC and Kubernetes are too much for one developer. Still, merging services before the report of 2027-01-03
would cost more than it saves, because the code, the contracts and the tests already exist.

## P2. The biggest risk is the unproven path, so new features should stop

No automated check takes one photo through labels, training and packaging to a running device. `service/deploy/smoke-test.sh`
only checks that `ml-worker` and `packager` are up and waiting. The starter model has no `.blob`, so the OAK-D S2 cannot run it
(`service/training/starter/README.md`). Until this path has run once on the real camera, every new feature adds risk to the demo.

## P3. "My keys" versus "keys" will probably fail in the demo

`device/runtime/src/sensepath_runtime/personal.py` compares the colour histogram of a whole reference photo, background included,
with the tight crop of a detected object. A photo of keys on a table mostly describes the table. The threshold of 0.75 has never been
measured on real photos. The fix is to crop the reference photos to the object, which matters more than a learned embedder.

## P4. The site's own voice should be the second choice, not the first

A blind person usually has NVDA or TalkBack already. Two voices at once are worse than one, so the first question on the site
should be whether the person has a screen reader, and the built-in voice should start only for those who say no.

## P5. What to do until 2027-01-03, in this order

1. Train on the GTX 1050 PC, get a `.blob`, build a package and run it on the OAK-D S2.
2. Fix P3 and measure it on 20 real photos.
3. Deploy to Azure and restore one backup there.
4. Write the report. No other features.
