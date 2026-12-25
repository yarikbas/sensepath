# e2e

Browser end-to-end tests ([Playwright](https://playwright.dev)) of the whole service, run against a
running cluster — locally after `service/deploy/up.sh`, in CI by the `smoke` job after the API smoke test.

- `tests/user-journey.spec.ts`: a new user registers, confirms the device with the three words from
  the letter in Mailpit, sets a password, goes through the menu, creates a dataset, pays for a month on the test payment page and asks support (one serial flow).
- `tests/a11y.spec.ts`: home, login, registration, confirmation and new-password pages have no serious or critical
  [axe](https://github.com/dequelabs/axe-core) WCAG 2.1 AA problems, on desktop and on a phone.

```bash
npm ci
npx playwright install chromium   # once
npm test                          # E2E_BASE_URL=http://localhost:8080 E2E_MAILPIT_URL=http://localhost:8025 by default
npm run typecheck
```

## Walks without a cluster

`usability/walk.mjs` goes through what a person with a device does (sign in, own keys, a louder voice, pay…)
on the built site with made-up answers of the services. Every task is done with the keys the site names and
with Tab and Enter, as with an own screen reader. It counts the presses and fails when something cannot be
reached or when the site stays silent.

```bash
(cd ../web && npx ng build --configuration development)
node usability/walk.mjs ../web/dist/web/browser              # all tasks, about a minute
node usability/walk.mjs ../web/dist/web/browser pay --say    # one task and all that the site says
```

With `--nvda` the keys go through NVDA (Windows) and its words are printed; the `screen-reader` workflow does it for pull requests that change the pages.
