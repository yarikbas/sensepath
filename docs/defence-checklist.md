# SensePath coursework checks, 26 December 2026

Baseline for this review is origin/dev bcd13ca9. Main is 4fa86ac4.

## Owner decisions for the web review

- Keep the login email link-free. Explain the attached recording on the site.
- Default to detailed speech and offer a shorter setting. Ask for clarification when a command is uncertain, offer numbered alternatives for multiple matches and require confirmation for destructive actions.
- Ask which occurrence to replace when dictated text contains repeated letters.
- Defer the catalogue expansion until model experiments finish. Keep the existing 13-class model.
- Keep support text-based with speech playback through the defence. Unify styling without changing navigation.
- Use feature branches and merge reviewed, passing PRs into dev. The owner reviews the complete site before release. Main and Azure remain separate decisions.

## Before the first report on 3 January

1. Check the web changes in a browser. Switch to mail during the spoken password, then return. Confirm silence in the background, no repeated prompt and one active microphone. Test a denied microphone too. Check Control, Escape, dialogs, field shortcuts, email corrections and model authors with a screen reader. Regenerate Ukrainian recordings with HolosTTS and review missing stresses. Review the remaining page layouts and prompts with the owner.
2. Keep the catalogue private. All 7,313 train and 1,624 validation file names in the local core archives were present for 100 categories. Check image contents, attribution and split isolation separately. Resolve missing author names before publication. Locate the larger set and audit a sample before importing anything.
3. Collect things-100.onnx, metrics.csv and log.txt from the existing Kaggle run. Evaluate chosen_for and people_complete on validation and compare the original 13 classes on control images. Keep test sealed until the final selection.
4. Review PR 158. Pair a matching agent and server from dev after removal of six-digit codes. From 29 December use PR 124 on OAK-D with own keys, other keys and an empty scene. Record direction, distance, false matches and time to first reply. Freeze the RF-DETR threshold at 0.55 before new scenes. Retain YOLOX unless an alternative passes by 4 January.
5. For PR 159 first test a configuration containing only unknown personal items. Configuration.Settings currently throws NothingKnown. Verify package generation, reference photos and explicit search together before changing that contract. Keep the rejection for an unusable configuration without references.
6. Verify inclusive date boundaries and CSV contents on the existing statistics page. Run a short local load check and one GPU training. Capture screenshots from the reviewed version. Reduce the report to 20–30 pages and check references and access dates.
7. Obtain owner review before merging or deploying. Check upgrade on the release PR and verify Azure after deployment.

## Second check on 8 January and demo week of 11 January

Rehearse sign-in, configuration, pairing, package delivery and offline search with the selected model. Keep a tested local setup available for the live demo.
