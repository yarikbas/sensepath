# speech

Says any Ukrainian text with the voice of the site. Python, stateless (no database).

The texts of the site are recorded ahead (`service/web/tools/voice`), because most browsers have no Ukrainian voice and a good one is too
heavy for a browser. Nobody can record ahead what people write: the names of their things and configurations, answers of support, new
frequent questions. The site sends those here. See [ADR-0013](../../docs/adr/0013-live-voice-on-the-server.md).

| Path (through the gateway, `/api/speech`) | Auth | What |
|---|---|---|
| `POST /say` `{"text": "Ключі від дачі"}` | bearer, any role | `audio/mpeg`. Up to 300 letters; nothing to say or too long → `400 InvalidText`; too many are waiting → `429 Busy`; the voice is still being loaded → `503` |
| `GET /health/live`, `/health/ready` | none | Probes; ready when the voice is loaded (a few seconds); after a failure it is loaded again, at first in 5 seconds |

## How a text becomes a sound

1. `words.py`: signs, numbers, dates ("3 січня 2027 р. о 14:05"), codes and Latin letters become Ukrainian words.
2. `stress.txt` has the stress of every word of the site, marked by hand. Other words get it from the dictionary of
   [ukrainian-word-stress](https://pypi.org/project/ukrainian-word-stress/) (MIT), and what is not there is guessed (`stress.py`). Of 2,000
   words marked by hand the dictionary knows all but 34 and agrees on 93 %; the wrong ones are mostly verbs, so names of things fare better.
3. `voice.py`: HolosTTS (MIT), speaker 36, int8, the same as in the recordings. On two cores a name takes 0.2–0.5 s and a sentence of
   120 letters 1.5–2 s.

One phrase is made at a time, because the voice takes the whole processor. The last 500 are kept in memory and nowhere else. Texts are
never written to the log, and answers are `no-store`: a name may be private.

The process takes about 460 MB and up to 200 MB more during a long sentence.

## Settings

| Variable | Default | |
|---|---|---|
| `Speech__Model` | `/models` | The folder `onnx-int8` of HolosTTS; the image has it |
| `Speech__Threads` | `2` | |
| `Jwt__JwksUrl`, `Jwt__Issuer`, `Jwt__Audience` | as in the other services | Whose tokens are accepted |

## Run and test

```bash
uv sync
uv run pytest                                  # without the model
SPEECH_MODEL=<folder> uv run pytest            # the real voice as well
docker build -t sensepath-speech:dev service/speech   # downloads the model, 323 MB, and checks it
```
