/** Walks the mock-up with NVDA and writes down what it says: node usability/nvda-mockup.mjs (Windows). */
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');
const { nvda } = require('@guidepup/guidepup');
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css' };
const folder = new URL('./mockup', import.meta.url);
const server = createServer((request, response) => {
  try {
    const body = readFileSync(new URL(`${folder.href}${request.url.split('?')[0]}`));
    response.setHeader('content-type', TYPES[request.url.split('?')[0].split('.').pop()] ?? 'text/plain');
    response.end(body);
  } catch {
    response.statusCode = 404;
    response.end();
  }
}).listen(0);
const url = `http://localhost:${server.address().port}/proto.html`;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const log = [];
const note = (x) => { log.push(x); console.log(JSON.stringify(x)); };

async function walk(name, state, keys, query = '') {
  const browser = await chromium.launch({ headless: false, args: ['--force-renderer-accessibility'] });
  const page = await browser.newPage();
  await nvda.start();
  try {
    await page.goto(url + query);
    await page.bringToFront();
    if (state) await page.evaluate((s) => window.proto.reset(s, 'home'), state);
    await pause(2500);
    note({ walk: name, start: await nvda.spokenPhraseLog() });
    for (const key of keys) {
      const before = (await nvda.spokenPhraseLog()).length;
      if (key === 'answered') await page.evaluate(() => window.proto.answered());
      else if (nvda.keyboardCommands[key]) await nvda.perform(nvda.keyboardCommands[key]);
      else if (key.startsWith('type:')) await nvda.type(key.slice(5));
      else await nvda.press(key);
      await pause(1100);
      note({ key, said: (await nvda.spokenPhraseLog()).slice(before), ...(await page.evaluate(() => ({ screen: window.proto.screen(), voice: window.proto.state().voice, focus: document.activeElement.id || document.activeElement.innerText?.slice(0, 40) }))) });
    }
  } catch (e) { note({ walk: name, error: String(e) }); }
  finally { await nvda.stop(); await browser.close(); }
}
const inside = { signedIn: true, paired: true };
const F = 'reportCurrentFocus';
await walk('first', null, ['Tab', 'Enter', F, 'type:olena@example.com', 'Enter', F, 'type:one two three', 'Enter', 'Tab', 'Enter', 'answered', F]);
await walk('first-late', null, ['Tab', 'Enter', F, 'type:olena@example.com', 'Enter', F], '?late=150');
await walk('first-arrows', null, ['ArrowDown', 'Enter', F]);
await walk('switch-off', inside, ['Tab', 'Tab', 'Enter', 'moveToNextButton', 'moveToNextButton', 'Enter', F]);
await walk('help', inside, ['Tab', 'Tab', 'Tab', 'Tab', 'Enter', F, 'type:help', 'Enter']);
mkdirSync('out', { recursive: true });
writeFileSync('out/nvda-mockup.json', JSON.stringify(log, null, 1));
server.close();
process.exit(0);
