# Ready-made dataset

414 photos of 13 household classes with 603 boxes; every class is on at least 33 photos, taken by different people from different
sides, in different rooms and light. `starter.json` lists the classes, the photos with their boxes (fractions
0..1 from the top-left corner) and whom to credit.

All photos come from [Open Images V7](https://storage.googleapis.com/openimages/web/index.html) (Flickr photos under CC BY 2.0,
which allows changes and any use as long as the author is named).

The photos were scaled down to at most 640 px and their metadata was removed; when they are imported, media blurs
faces. The authors are named in `starter.json` and on the site (`/datasets/starter`), which CC BY requires: keep both
when you change the photos. The photos keep their own licences, not the licence of this repository.

Boxes come from Open Images where it had them; missing ones were drawn by hand and every photo was looked at.

## Classes left out on purpose

- **Hryvnia banknotes**: no openly licensed set with photos of both sides was found yet; the plan is to photograph them
  ourselves (`docs/decisions-log.uk.md`).
- **Bank card**: open collections have almost no real cards, and a real card shows its number and owner.

## Changing it

1. Put the photo into `photos/` and add it to `starter.json` with a new `id` (a UUID), boxes for **every** object of
   the listed classes on it, its author, page and licence. Only licences that allow changes and any use.
2. A new class needs at least 30 photos from different sides.
3. After changing classes, train again and replace the model in `service/training/starter/` (see its README).

## More things: packs

About 282 more things lie outside git, in the open dataset
[schedriy/sensepath-catalogue](https://huggingface.co/datasets/schedriy/sensepath-catalogue) ([ADR-0014](../../../docs/adr/0014-catalogue-packs.md)).
`CataloguePacks__Url` in `deploy/helm/sensepath/values.yaml` points at one revision of it.

`packs.json` is a list of packs, each like `starter.json`. A photo also has `place`: `{archive, offset, length, sha256}`, where
its bytes lie in an uncompressed `tar`. A box may name a thing of another pack or of `starter.json`: it appears when that thing
is there. Put a photo into one pack only, and keep the ids of packs and photos when you change them.
