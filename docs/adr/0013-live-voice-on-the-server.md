# ADR-0013: What nobody could record is said by a voice on our server

Status: accepted (2026-12-25)

## Context
The site speaks Ukrainian from recordings, because most browsers have no Ukrainian voice. What people write themselves was left out or
read word by word: names of their own things and configurations, answers of support, frequent questions added later. For somebody who
does not see the screen a list of things without names is useless.

## Options
- **A voice in the browser.** The chosen one, HolosTTS, is 323 MB and takes 1–2.5 s for a short sentence there. Light ones sound
  different from the recordings, so one phrase would be said by two people.
- **A cloud service.** Costs money for every letter and gets the names of people's things.
- **The same voice on our server.** One more service of about 0.5 GB of memory; the sound fits into the recordings.

## Decision
A new service, `speech`, says a text of up to 300 letters and returns an MP3. It has no database. Only people who are signed in may
ask. The site asks only for words without a recording, and for a whole sentence when it would otherwise be put together from single
words. It asks two pieces ahead, waits at most 5 seconds and leaves a failing service alone for a minute; then the voice of the
browser says the words, or they are left out as before.

Names of people are still not said at all: that was the decision of the owner of the product, not a limit of the voice.

## Consequences
- What a person wrote leaves the browser for our server once more, to be said. It is not logged and not stored.
- The stress of an unknown word may be wrong. Words seen often go into `stress.txt`.
- The pronunciation (`words.py`, `voice.py`) lives in this service, and the tools that record the site use it, so both sound alike.
- English is still read by the browser.
