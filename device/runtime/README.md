# SensePath device runtime

Runs the package the [agent](../agent/README.md) installed: the detector looks, the device speaks, and the
joystick (a keyboard for now) or the voice controls it. Works offline.

```
~/.sensepath/current.json ──▶ package: model/detector.blob | .onnx, labels.json, names.json, config.json
                                   │
camera (OAK-D / webcam / photo) ─┤──▶ Runtime ──▶ Speaker (Piper / print)
joystick (keyboard) ───────────────┤      ▲
voice (Vosk, push to talk) ────────┘──────┘
```

## Modes and joystick (decision 11.8; the mapping comes from the website settings)

| Gesture | Default action |
| --- | --- |
| ↑ / ↓ | previous / next mode: find things → what is around → read text → banknotes → settings → connecting to the website |
| ← / → | scroll inside a mode (in "find things": which object to look for) |
| ● | run: say where the chosen object is, describe what is around, read the text, name the banknotes or connect to the website |
| hold ↑ / ↓ | louder / quieter, never below 20 % |
| hold ← | stop speaking |
| hold → | repeat the last sentence |
| hold ● | push to talk: «що навколо», «знайди ключі», «прочитай», «яка це купюра», «гучніше», «повтори», «це не мої», «під'єднати пристрій», «стан», «стоп», «вимкни» |
| ● ×2 | status: mode, model and settings versions |
| ● long | power off |

On the keyboard: arrows, Shift+arrows (hold), Enter, Shift+Enter or `T` (push to talk), Tab (double), Esc or `q` (long).

The very first start speaks the "not a medical device" warning (decision 11.7), then never again.

Every start ends with a check (UC-01): the camera gives pictures and the microphone gives sound.

| What it finds | What it says |
| --- | --- |
| all is well | «Готово. Режим: пошук речей.» |
| the camera needs a few seconds | «Вмикаюся, зачекайте.», and the rest when it is there |
| no sound from the microphone | «Працюю, але мікрофон не чує, тому голосових команд не буде.» |
| no pictures | «Не готово. Камера не працює. Перевірте кабель і перезапустіть пристрій.» |
| no camera or another failure | «Не готово.» with the reason, and the program ends |

«Перевір пристрій» repeats the check, tells the version of the model and names the own things that need better photos
([Personal items](#personal-items-мої-ключі-vs-ключі)).

### A new device

Without a package the device does not end: it says which button to press and waits. The [agent](../agent/README.md) has to run next to it
(`sensepath-agent watch`).

| What happens | What it says |
| --- | --- |
| turned on for the first time | «Пристрій ще не під’єднано до сайту. Щоб під’єднати, натисніть центральну кнопку.» |
| ● | «Під’єднуюся, зачекайте.», then «У вас є три хвилини. Відкрийте на сайті «Мій пристрій» і виберіть «SensePath».» |
| somebody takes it on the website | «Під’єднано до сайту. На сайті відкрийте «Мій пристрій» …» |
| nobody does | «Час для під’єднання минув. …» |
| no internet | «Немає зв’язку із сайтом. …» |
| the website refuses | «Сайт не зміг під’єднати пристрій. …» |
| the configuration comes | «Конфігурацію отримано. Вмикаюся, зачекайте.», and it works |
| the configuration does not start | the reason, then «Ця конфігурація не запускається. Завантажте іншу …», and the next one is tried |

To connect a working device to another account, choose the mode "connecting to the website" (↑ from "find things") and press ●.

## What it says

Following the user's settings from the website:

- **certainty:** in words (nothing, «мабуть», «можливо») or in percent;
- **threshold:** anything less certain is not mentioned;
- **direction:** sides (ліворуч, прямо, праворуч) or clock face (на 11, 12, 1 годині);
- **distance:** in half-metre steps from the stereo camera, measured at the same moment as the picture; without such a
  measurement it is not mentioned;
- **classes to name:** only the chosen ones.

When the last picture is older than 3 seconds (a loose cable, a crashed camera), it says «Камера не працює» instead of
naming things that may be gone.

At most three objects, the most certain first. Names of the starter library are built in; for other classes the package
brings the name their owner gave them (`names.json`: `my-cup` → «моя чашка»).

## What it understands

After «знайди», «де» or «шукай» any form of the name works: «знайди сумку», «де моя сумка», «знайди картку» for
«банківська картка», and numbers in words: «сто гривень» or just «сто». The more words of a name it hears, the better:
with both a «чашка» and a «моя чашка» in the package, «знайди мою чашку» looks for the second. If nothing fits, it says
so instead of looking for something else. The rules are in `spoken_names.py`.

Turning off takes two presses (or two «вимкни») within 10 seconds, with nothing else between them: a long press in a
pocket or a misheard word must not leave a person without the device in the street.

The person's own things can be asked for by their names and come first when scrolling. The device never answers with
another thing as if it were the own one:

| Asked | In sight | Answer |
| --- | --- | --- |
| «знайди мої ключі» | mine and somebody else's | «Мої ключі ліворуч.» |
| «знайди мої ключі» | only somebody else's | «Мої ключі не бачу. Є несхожа річ: ключі праворуч.» |
| «знайди мої ключі» | keys that look like mine, but not enough to be sure | «Схоже, мої ключі ліворуч.» |
| «знайди мої ключі», no photos of them in the package | some keys | «Не знаю, чиє це: ключі праворуч.» |
| «знайди ключі» | mine and somebody else's | mine, otherwise any |

### Leading to the thing

After «знайди» the device keeps looking (`guide.py`) and speaks only when something changes: another direction, half a
metre closer or farther, out of sight, in sight again. It never cuts its own sentence and leaves two seconds between them.

| What happens | What it says |
| --- | --- |
| the thing moves to the middle | «Прямо, 2,5 метра.» |
| 60 cm or less to it | «Зовсім поруч, прямо.», and that is the end |
| out of sight for 3 seconds | «Ключі вже не бачу, востаннє ліворуч.» |
| not in sight when asked | «Ключі не бачу. Повільно повертайтеся, я шукаю.»; with «5 секунд тому було ліворуч» when it was seen in the last 30 seconds |
| not in sight for 30 seconds | «Досі не бачу. Більше не шукаю.» |

«Стоп» or any other command ends it, except the volume and "repeat". When nothing changes for a minute it ends silently.
Asked for "my" thing without photos of it, the device says «Не знаю, чиє це» once and leads nowhere.
It leads to a thing, not around obstacles: the cane does that.

### Reading text

«Прочитай» or ● in the mode "read text" reads what is in front of the camera, in Ukrainian and English and without the
internet. The device says «Читаю.», takes a full-size picture and reads it a second or two later; anything else the
person does meanwhile calls it off. The page may lie on its side or upside down.

- Rows without a full stop are read with a pause; rows of a receipt are read across, columns of a page one after the other.
- A number that is not quite clear is said with «мабуть»: a wrong letter is heard, a wrong digit is not.
- What cannot be made out is left out: «Частину тексту не розібрав.»
- Text at the edge of the picture: «Текст не вміщається: праворуч.»

Never rely on it for the dose of a medicine.

`models/text-lines.onnx` finds the lines (`adapters/text_reader.py`), [Tesseract](https://github.com/tesseract-ocr/tesseract)
reads them. Words of 42 drawn labels and notices, 1280 x 720, read correctly (the share of all words):

| | Straight | Slanted 6°, a little blurred | Slanted 12°, small, blurred |
| --- | --- | --- | --- |
| Tesseract alone | 70 % | 65 % | 12 % |
| With the lines found first | 98 % | 98 % | 76 % |

Of the numbers read with a confidence of 90 % or more about one in fifty was wrong, of the others every second. These are drawn
pictures. On 22 real photos of bottles, 640 pixels wide, only the largest words were read, and most often the device said that it
could not make the text out. It has not been tried on a real OAK-D.

### Banknotes

«Яка це купюра» or ● in the mode "banknotes" names the hryvnias in front of the camera, from left to right, and adds them up: «200 гривень
ліворуч, 50 гривень праворуч. Разом 250 гривень.» Any side and turn will do; a folded note is enough when about half of it is seen. Paper
notes of 1, 2, 5 and 10 hryvnias and all series before 2003 are named too, but with «вже не приймають» and outside the sum. It does
**not** tell whether a note is genuine.

There is no trained model (`adapters/banknotes.py`): small details of the picture are compared with 76 known sides of notes of 1 to 2000
hryvnias, and a note counts only when at least 12 details lie as on one flat sheet of paper. Measured in the cloud, about a second a picture:

| | Named right | Named wrong | Not seen |
| --- | --- | --- | --- |
| 20 notes on 8 real photos (values 1 to 100 and 500, most of older series) | 17 | 0 | 3 |
| 110 other scans laid into photos of rooms, at an angle | 110 | 0 | 0 |
| the same, folded in half | 103 | 0 | 7 |
| the same, small (a quarter of the width) | 96 | 0 | 14 |
| the same, very dark | 96 | 0 | 14 |
| the same, badly out of focus | 57 | 0 | 53 |

No note was seen on 124 photos of other money, 207 photos of rooms and 42 of text. Not tried: crumpled and worn notes, notes in a hand, 200, 1000 and
2000 on a real photo, a real OAK-D. A new note is added with `tools/build_banknotes.py`.

## Voice commands

The recogniser listens only for what the device can do: the commands, and every verb of looking with every thing of the
package in the form that agrees with it (`what_can_be_said.py`). What it hears counts only as a whole phrase of that list.

Measured on 24 December 2026 with `vosk-model-small-uk-v3-nano`: 31 phrases, three synthesised voices, clean and with
noise at 15 dB, and 40 ordinary sentences in the same voices.

| | any word of the language | the list, whole phrases |
| --- | --- | --- |
| commands done right, of 186 | 58 | 159 |
| wrong commands instead of them | 0 | 0 |
| ordinary sentences taken for a command, of 120 | 11 | 14 |

Of the 27 that were not heard 14 are «знайди …» in noise and six are «стоп»; «досить», «годі» and «зупинись» stop too and
were heard every time. A word heard as «вимкни» does not turn the device off: it has to be said twice.

No person has spoken to it yet. «Вимкнись», «опиши» and «самоперевірка» are not in the vocabulary of that model: it hears
«вимкни» and «опишіть» instead, which mean the same here. An own thing whose name has a word the model does not know
(«Мурчикові ключі») is found with «знайди мої ключі». The numbers of the words in that model do not fit its own graph;
`vosk_words.py` puts that right. A large model without `graph/Gr.fst` cannot be narrowed and listens to everything.

## Run

```bash
uv sync                                   # fake camera + printed speech: try anywhere
uv run sensepath-runtime

uv sync --extra oak --extra voice --extra read   # the real wearable
uv run sensepath-runtime --camera oak --speech piper --voices ~/piper-voices --vosk ~/vosk-model-small-uk-v3-nano
uv sync --extra webcam                    # a laptop webcam and the ONNX model, no distance
uv run sensepath-runtime --camera webcam
uv run sensepath-runtime --camera photo --photo table.jpg   # the same model on one picture
```

Reading text needs Tesseract with Ukrainian: `apt install tesseract-ocr tesseract-ocr-ukr`, on Windows the
[installer](https://github.com/UB-Mannheim/tesseract/wiki) with "Ukrainian" ticked. Without it the mode is left out. Banknotes need only the extra `read`.

Downloads for the real device: [Piper](https://github.com/rhasspy/piper/releases) with the `uk_UA-ukrainian_tts-medium` voice,
and a Ukrainian [Vosk model](https://alphacephei.com/vosk/models).

A voice that is not installed or does not work is replaced by `uk_UA-ukrainian_tts-medium`. If Piper itself fails, the
device beeps and keeps running. The last spoken file is in `~/.sensepath/speech/`; older ones are removed.

A package the agent installs meanwhile is taken at the next press: the device says «Встановлюю оновлення, зачекайте» and
asks to repeat the command. Stop, volume and power off work meanwhile. If the new package does not start, the previous
one keeps working; `running.json` tells the agent not to remove it, and which one did not start, so the website says so. The same after a restart: a new package that does
not start, or files damaged by a power cut, bring back the one that ran last, and the device says so.

Without a terminal, every input line is a gesture name, which is handy for demos and scripts:

```bash
printf 'down\ncenter\nlong-center\nlong-center\n' | uv run sensepath-runtime
```

## Tests

```bash
uv run ruff check . && uv run ruff format --check .
uv run pytest
```

The OAK, webcam, Piper and Vosk adapters need hardware and are checked on the device. The rest is tested: the YOLOX decoder, the age of a picture, the key mapping, the choice of a voice and the volume.

## Who says what a thing is

When the package lists a specialist for `name`, the detector only says where something is, and DINOv2 with the head from
`detector.onnx` says what (`namer.py`): with few photos to learn from it is much better at that. A picture is named once, when
somebody asks, not for every frame. Without the specialist, or when it does not open, the detector names the things itself. Numbers:
[README of ml-worker](../../service/ml-worker/README.md).

A detector that gives finished boxes, such as a small transformer, says so in the metadata of its `detector.onnx`; the contract is in
`ready_boxes.py`. The processor of the computer runs it, because the chip of the OAK-D S2 cannot: a package without `model/detector.blob`
makes the runtime take pictures and depth from the OAK and look for the things itself. The distance is that of the moment of the picture, and
the age of an answer counts from the picture too, so a computer that thinks longer than about a second and a half says that it has lost the
camera instead of telling what was there before. Not tried on a real OAK-D yet. Such a package has format 2, which an older device refuses
([ADR-0011](../../docs/adr/0011-detectors-on-the-computer.md)).

## Personal items ("мої ключі" vs "ключі")

On the website a user makes a dataset of kind "personal item": one class (for example `keys`) and at least
3 photos of their own thing. The packager puts those photos into the package (`personal.json`,
`personal/<id>/<n>.jpg` or `.png`). At start the package's own `detector.onnx` cuts the item out of each photo, so
that a small item on a big table is not compared as a table; photos where it finds nothing are used only when it
finds the item on none of them. When the detector finds an object of that class, the object's crop is compared with
the photos, and the best match is spoken by the user's name for it. One item names at most one object in a frame.

The comparing is done by a second small model that the package brings (`specialists/own-things.onnx`, run on the CPU by
`PatchMatcher`): the detector says "keys", and this one looks whose. It describes each of 16 x 16 parts of the picture
and looks for every part anywhere in the other picture, so a turned key ring still matches; the colours count a little,
too. The manifest carries the model's own two limits: from the first the thing is «схоже, мої ключі», from the second
«мої ключі». How they were measured is in the [README of the packager](../../service/packager/README.md).

The package also brings pictures of other people's things of the kind (`specialists/strangers/`). A found thing that is
as much like them as like the own one is not taken for the own one; the manifest has separate limits for this. Without such
pictures the limits of the model alone hold.

One picture may be blurred, so an own thing is judged by several (`tracks.py`): before the answer the device takes three
pictures 0.3 s apart (with a slow detector it waits for newer ones, two seconds at most), and while it leads to the thing it keeps the last five of the last seconds. The middle score counts. A
thing is followed when its place and its look agree; when two would fit, both are judged anew. When two own things of a
kind are almost equally alike, the answer is «схоже».

**«Це не мої».** When the device takes another person's thing for the own one, the person says so within a minute. The device keeps the
crop it has just spoken of (`~/.sensepath/not-mine`, the last 10 for each own thing; they never leave the device) and no longer names anything that is
more like it than like the own photos. «Таки мої» takes the last one back. On the 86 things of CO3D this stops 64 % of the next
times the same foreign thing would be named, and costs 1.6 % of the pictures where the own one was recognised. With a looser rule more own ones are
lost than it is worth (12 % against 85 %).

| own things recognised when 5 % of the foreign pictures pass | 11 things of blind people (ORBIT-India) | 86 things (CO3D) |
| --- | --- | --- |
| one picture, compared with the own photos only | 51 % | 64 % |
| and with 40 strangers | 79 % | 78 % |
| and three pictures | 88 % | 85 % |

These are ready cuts of pictures, not a search with a camera, and 12 strangers come with the package.

**How many photos.** One photo of a thing (CO3D) is enough for 56 % of its pictures, three for 82 %, six for 91 %. A photo from a new side adds much, a
photo like the ones already there adds little:

| how alike the new photo is to the nearest one there | own thing recognised more often by (86 things, CO3D) |
| --- | --- |
| below 0.6 | 15 % |
| 0.65 to 0.7 | 11 % |
| 0.75 to 0.8 | 6 % |
| above 0.8 | 3 % |

So «перевір пристрій» asks for one more photo while there are fewer than six and each is on the mean less than 0.7 like its nearest: there are sides between them
that nobody has shown. With three such photos 33 % of the pictures were still missed (with closer ones 11 %) and a fourth photo gave 8 % (3 %). On the few
things of blind people (ORBIT-India, 5 to 10 things) the difference is smaller: a fourth photo gave 10 % and 4 %. Photos that all show the same side pass
as enough: the device cannot know that there is another one. It also says when the detector sees the thing on none of its photos.

A package made before that, or a model that does not open, leaves the colours alone (`ColorHistogramMatcher`, limits 0.75
and 0.94). That tells a red key fob from a blue one, but is weak: at 0.75 it takes most other things of the
kind for the own one.
