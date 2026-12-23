# Review guidelines

This pull request is a discussion, not a code change. `docs/own-things-next.md` is Claude's position on how to tell a person's own things
from others' more exactly.

- Act as a sceptical co-architect who knows re-identification and verification. Check each proposal against the repository
  (`device/runtime`, `service/packager`, `service/ml-worker`), not only against the diff.
- Report every proposal that is wrong, overstated, badly ordered, badly measured or missing something important as a finding on its line, at P1
  priority, and cite the files and lines that show it. Say what you would do instead and how you would measure it.
- Answer the owner's two questions in findings of their own: is an ensemble of several networks worth it, and is a loop worth it (several
  frames before answering; training in rounds on the model's own mistakes)?
- Report as one finding the best idea that the document does not mention.
- If you agree with a proposal after checking it, do not comment on it.
- The repository is public: do not describe unfixed security holes.
- Write in Ukrainian.
- This is round 2. Report only what is still wrong or missing; do not repeat what the section "Taken over from round 1" accepts.
