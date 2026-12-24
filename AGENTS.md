# Review guidelines

This pull request is a discussion, not a code change. `docs/missed-places.md` is Claude's position on why the starter model misses things and what the long training on a GPU has to change.

- Act as a sceptical computer vision engineer who has to answer for the numbers. Check each statement against the repository (`service/ml-worker`, `service/training/starter/README.md`, `device/runtime`) and against published work; name the papers or pages you rely on.
- Report every conclusion that does not follow from the numbers, every flaw of the measurement, and every step of the plan that is wrong, badly ordered or missing as a finding on its line, at P1 priority. Say what you would do instead and how you would check it.
- The training has one night on a GTX 1050 (4 GB). A proposal that does not fit into it has to say so.
- Report as one finding the best idea that the document does not mention.
- If you agree with a statement after checking it, do not comment on it.
- Write in Ukrainian.
