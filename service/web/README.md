# web

Angular 22 + Angular Material front end for every role. UI text is Ukrainian (Transloco, `public/i18n/uk.json`); code is English. Installable as a PWA.

## What is inside

| Folder                   | What it does                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/core/auth`      | Session: access token in memory, refresh token behind the `TokenStorage` port (localStorage adapter). `authInterceptor` adds `Bearer` to `/api/*` calls and refreshes once on `401`. Guards: `authGuard`, `guestGuard`, `areaGuard(area)`. The site works in one mode at a time (`AuthService.mode`, switched on `/settings/mode`); `access.ts` says what each mode shows, and the menu, the routes and the voice commands all ask it. |
| `src/app/core/dictation` | Filling in and pressing by voice. `PageVoice` (loaded with the microphone) finds fields and buttons of the open page by their accessible names; `spoken-text` turns speech into addresses, numbers and punctuation; `<app-dictate [for]="field" />` is the microphone next to a text field.                                                                                                                                            |
| `src/app/core/photos`    | Port `PhotoCheck` with a canvas adapter: finds dark and blurry photos in the browser, so a blind person hears at once which ones to take again. The limits were chosen on the ready-made dataset.                                                                                                                                                                                                                                      |
| `src/app/core/next-step` | The one thing to do next, shown on the home page.                                                                                                                                                                                                                                                                                                                                                                                      |
| `src/app/core/narrator`  | Reads the whole interface aloud. `Narrator` keeps the person's choice and the only queue of phrases; `PageNarrator` (loaded on demand) follows the focus, typing, messages and Alt+arrows; `describe` and `reading-order` turn elements into words, with names and roles from `dom-accessibility-api`.                                                                                                                                 |
| `src/app/core/voice`     | Voice control for blind users. Ports `SpeechInput` / `SpeechOutput` with Web Speech API adapters; `VoiceCommandMatcher` maps a transcript to a command using phrase lists from the language file; `VoiceControlService` runs the commands and answers through the screen reader (aria-live) and speech.                                                                                                                                |
| `src/app/core/news`      | `News`: what waits for the person (unread answers from support, datasets an admin sent back). The menu shows the number and the home page the links. It asks again when a page opens, at most every 30 seconds.                                                                                                                                                                                                                        |
| `src/app/core/ui`        | `Confirm` asks before a step that is hard to take back; `injectFocusAfterRender` moves the keyboard focus when the pressed button disappears.                                                                                                                                                                                                                                                                                          |
| `src/app/core/i18n`      | Translation loader and a title strategy that translates page titles and announces every navigation.                                                                                                                                                                                                                                                                                                                                    |
| `src/app/core/training`  | `TrainingApi` (ready datasets, jobs, cancel, models, publish, where to train, connected computers) and error-code mapping for the training service.                                                                                                                                                                                                                                                                                    |
| `src/app/core/devices`   | `DevicesApi` (settings, pairing codes, devices, published models, packages, zip download), error-code mapping, and `parseSettingsCommand`, which turns phrases like «гучність 60» or «повільніше» into a settings change.                                                                                                                                                                                                              |
| `src/app/pages`          | Login, registration (with the "not a medical device" consent), email confirmation, home, profile, 404. Pages are lazy-loaded.                                                                                                                                                                                                                                                                                                          |

## Accessibility rules

- Skip link to `#main-content` is the first focusable element; every page has one `h1`.
- Every navigation updates the tab title and is announced.
- Form errors: focus moves to the first invalid field; server errors use `role="alert"`.
- When an action removes the pressed button, the focus goes to the next similar button, the heading or the new status, never to the top of the page. A button that is off only while a request runs uses `disabledInteractive`, so it keeps the focus.
- The answer to a button appears next to it. Work that ends later (a package is built, photos are cleaned) is said in a `role="status"` line, because a screen reader does not notice a changed table or list.
- Charts are decoration (`aria-hidden`): the same numbers are always in a table next to them.
- A page whose changes are lost on leaving implements `MayHaveUnsaved` and gets `unsavedGuard` in the routes.
- Reading aloud: button or **Alt+O**. The first Tab ever offers it; the answers are "read", "I have a screen reader" and "no" (Escape). A browser never tells a site that a screen reader runs, so the person says so, and then the site itself keeps silent and only fills live regions.
- While it is on, the focus, typed characters (never those of a password), errors, `role="status"` / `role="alert"` messages and dialogs are spoken, and **Alt+↓ / Alt+↑** read all the text of the page. It reads the same markup as a screen reader, so a new page needs only correct labels, roles and live regions.
- The voice comes from the browser. On Windows only Edge has Ukrainian voices (its online ones send the text to Microsoft); without a Ukrainian voice the site says so in English and shows a notice.
- Fields by voice: «заповни форму» or «поле назва», then dictate; «далі», «назад», «очисти», «готово» are commands, everything else is text. «Натисни зберегти» presses a button. One field alone: the microphone next to it or **Alt+G**. A new page gets all this from correct labels; add `<app-dictate>` after its text fields. Passwords are never dictated: other people and the speech service would hear them. A choice of files needs a real key press, so the voice only puts the focus on the button.
- With voice control on, results of actions are spoken even when the site is not read aloud. The end or a long piece of what the site has just said is ignored as an echo.
- Voice control: button or **Alt+V** (the physical key, so it works on the Ukrainian layout); say «допомога» for the command list. Moving between pages, reading a page, every device setting, filling in fields and pressing buttons work by voice. Phrases live in `voice.commands` of the language file, so a new language needs no code.
- The browser recognises speech, and Chrome sends the sound to Google. The first press only says so (`voice.notice`); the second one turns the microphone on. After a failure recognition waits 1 and 2 seconds before it starts again, and the third failure in a row turns voice control off with an explanation.
- Logging out by voice needs the bare command «вийти»: the microphone may hear a screen reader say "Вийти, кнопка".
- Reading a page says only the chosen option of every list.
- Reading aloud ends with **Escape**, the «Зупинити читання» button or a lone «стоп». Longer phrases heard meanwhile are ignored: they are most likely the site's own voice.
- A page can understand its own phrases: it registers a handler with `VoiceControlService.setPageHandler` and removes it when it closes. The settings page (`/settings`) uses this, so every setting can be changed and saved by voice (`settingsVoice.commands`).
- Numbers a screen reader must read digit by digit (the pairing code) get an `aria-label` with spaces between digits.

## Identity API used

Through the gateway (`/api/identity`): `POST auth/register` (202, sends a letter with a link), `POST auth/set-password` (tokens), `POST auth/send-link`, `POST auth/login`, `POST auth/refresh`, `POST auth/logout`, `GET users/me`, `PUT users/me/roles`.

## Run and test

```bash
npm ci
npm start        # http://localhost:4200, /api is proxied to the gateway on :8080 (proxy.conf.json)
npm test         # Vitest unit tests
npm run format   # Prettier
npx ng build     # production build with the service worker
```
