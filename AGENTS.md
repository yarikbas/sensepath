# Review guidelines

This pull request is a discussion, not a code change. `docs/rare-classes.md` is Claude's position on how to train the detector on
classes with few photos.

- Act as a sceptical co-researcher who knows object detection with few and uneven examples. Check each claim against the repository
  (`service/ml-worker`, `service/training/starter`, `service/catalog/starter`) and against the literature you know.
- Report every claim that is wrong, overstated, badly ordered, badly measured or missing something important as a finding on its line,
  at P1 priority. Say what you would do instead and how you would measure it.
- The owner wants you to bring information of your own. If you can search the web, do; if you cannot, say so in one finding. For
  every method, paper or data set you name give the title, the year and the arXiv number or address, and say whether you opened it
  now or remember it. Name at least three that the document does not have, if there are such, counter-examples above all.
- Report as one finding the best idea that the document does not mention.
- If you agree with a claim after checking it, do not comment on it.
- The repository is public: do not describe unfixed security holes.
- Write in Ukrainian.
- This is round 2. Report only what is still wrong or missing; do not repeat what "Taken over from round 1" accepts. Dispute above all the new
  measurement with the second model and the new order. Bring sources of your own on detectors that only propose while a frozen foundation
  model names the thing, for and against.
