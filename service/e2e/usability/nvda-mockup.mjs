/** Walks the mock-up with NVDA and writes down what it says: node usability/nvda-mockup.mjs (Windows). */
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');
const { nvda } = require('@guidepup/guidepup');
// Guidepup keeps only what is said within a second after a key. News of the device comes later, so
// everything that NVDA sends to the speech is written down here.
const { dirname, join } = require('node:path');
const { NVDAClient } = require(join(dirname(require.resolve('@guidepup/guidepup')), 'windows/NVDA/NVDAClient.js'));
const heard = [];
const { emit } = NVDAClient.prototype;
NVDAClient.prototype.emit = function (type, ...rest) {
  if (type === 'speak' && rest[0]) heard.push(rest[0]);
  return emit.call(this, type, ...rest);
};

const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json' };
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

// node usability/nvda-mockup.mjs [part] [parts]: the walks can be shared between machines.
const [part = 0, parts = 1] = process.argv.slice(2).map(Number);
let walks = 0;
async function walk(name, state, keys, query = '') {
  if (walks++ % parts !== part) return;
  const browser = await chromium.launch({ headless: false, args: ['--force-renderer-accessibility'] });
  const page = await browser.newPage();
  heard.length = 0;
  await nvda.start();
  try {
    await page.goto(url + query);
    await page.bringToFront();
    if (state) await page.evaluate((s) => window.proto.reset(s, 'home'), state);
    await pause(2500);
    note({ walk: name, start: [...heard] });
    for (const key of keys) {
      const before = heard.length;
      if (key === 'answered') await page.evaluate(() => window.proto.answered());
      else if (key.startsWith('wait:')) await pause(Number(key.slice(5)));
      else if (nvda.keyboardCommands[key]) await nvda.perform(nvda.keyboardCommands[key]);
      else if (key.startsWith('type:')) await nvda.type(key.slice(5));
      else await nvda.press(key);
      await pause(1100);
      note({ key, said: heard.slice(before), ...(await page.evaluate(() => ({ screen: window.proto.screen(), voice: window.proto.state().voice, focus: document.activeElement.id || document.activeElement.innerText?.slice(0, 40) }))) });
    }
  } catch (e) { note({ walk: name, error: String(e) }); }
  finally { await nvda.stop(); await browser.close(); }
}
const inside = { signedIn: true, paired: true };
const F = 'reportCurrentFocus';
const wait = 'wait:7000';
const toItem = (n) => [...Array(n).fill('Tab'), 'Enter'];
// The six tasks, then what goes wrong. The letters after `wait` are what NVDA says without being asked.
await walk('sign-in-and-pair', null, ['Tab', 'Enter', F, 'type:olena@example.com', 'Enter', F, 'type:one two three', 'Enter', 'Tab', 'Enter', 'answered', wait, F]);
await walk('wrong-address', null, ['Tab', 'Enter', 'type:olena', 'Enter', F]);
await walk('louder', inside, [...toItem(3), ...toItem(1), wait, 'Escape', F]);
await walk('switch-off-and-on', inside, [...toItem(1), ...toItem(2), wait, 'Enter', F]);
await walk('switch-off-device-silent', { ...inside, trouble: 'offline' }, ['Tab', ...toItem(1), ...toItem(2), wait]);
await walk('keys-blurred-photo', { ...inside, trouble: 'blur' }, [...toItem(2), ...toItem(1), 'Enter', ...toItem(1), ...toItem(1), F, 'moveToNextButton', 'Enter', wait]);
await walk('update-refused', { ...inside, trouble: 'refused' }, [...toItem(3), ...toItem(1), wait]);
await walk('no-internet', { ...inside, trouble: 'net' }, [...toItem(2)]);
await walk('help', inside, [...toItem(5), 'type:my device is silent', 'Enter', F]);
mkdirSync('out', { recursive: true });
writeFileSync('out/nvda-mockup.json', JSON.stringify(log, null, 1));
server.close();
process.exit(0);
