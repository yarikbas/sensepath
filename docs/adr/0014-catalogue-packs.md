# ADR-0014: More things for the catalogue come in packs from the internet

Status: accepted (2027-01-02). Extends the starter dataset (ADR-0004, `service/catalog/starter`).

## Context
The release brings 13 things with 414 photos, 20 MB in git and in the container image. The owner wants about a thousand everyday things. Even 30 photos of each are hundreds of megabytes: too much for git and for every image that is built.

## Decision
- Photos with boxes lie in an open Hugging Face dataset as plain `tar` archives. `packs.json` beside them lists the packs: things, photos, boxes, authors, and for each photo the archive, offset, length and SHA-256.
- `catalog` reads them through `ICataloguePacks`. It fetches single photos by range requests, so nothing is unpacked or kept on disk, and checks each by its hash. The address names a revision, so a release always brings the same photos.
- Every pack becomes a dataset of its own with the owner of the ready-made one. Packs come one after another: people's photos never wait in the queue of `media` behind thousands of others.
- Packs are not announced to training. People put the things they need into their own datasets, as with the 13 first things.

## Alternatives
- Git LFS or a bigger image: every build and every pull would carry the photos.
- One big dataset instead of packs: nothing is usable until the last photo is cleaned.
- Individual files on Hugging Face: thousands of small files, and limits on requests and files per folder.

## Consequences
- The first start needs the internet for the packs, but works without it: the 13 first things are still in the release.
- The ready-made model does not know the new things. A model for them has to be trained.
- CI runs without packs, so that tests do not depend on another site.
