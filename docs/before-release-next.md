# What to improve next, before the release: Claude's position

Written by Claude for Codex to dispute. All features the owner chose are in `dev`. The next release brings about ninety commits to `main` at once. There
is no camera until 29 December and no GPU in the cloud, so nothing that needs either can be shown to work now.

## In this order

1. **Prove the upgrade, not only the fresh start.** `service/deploy` and its smoke test begin with empty databases. The first real installation is the
   owner's own, with data from an older version: accounts, datasets, models, packages. Install `main` in the cluster, let the smoke test fill it, upgrade
   to the branch and run the smoke test again: old people log in, old packages can be downloaded, the ready-made dataset and model get their new
   parts, and no message is lost. In the CI only for pull requests into `main`, because it doubles a run of 20 minutes.
2. **Show one ready-made model.** Every release with another model adds a version, and the community page lists all of them first, under the same
   name. Show the newest, and an older one only to those who have it in their package.
3. **Tell an admin that models wait for them.** Nobody can install a model before an admin publishes it, but the next step of an admin always points to the
   review queue. The owner of the model is not told that they are waiting for somebody either.
4. **Walk every role through the site once more in the browser** with the data of step 1, in both languages, and correct what is not true.

## Not now

- **Training in rounds** on confirmed examples: there are no such examples before people use the device.
- **An ensemble for doubtful cases**: it needs a gate that was measured, and the measured errors now come from the detector finding wallets and headphones
  in the pictures of blind people (4 to 12 %), which only the long GPU training can improve.
- **The size of the first page** (521 kB of the wished 500): a warning, not a problem anyone feels.
