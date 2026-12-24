import { startSite } from './mock-site.mjs';
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');
const { nvda } = require('@guidepup/guidepup');

const site = await startSite(process.argv[2]);
const log = [];
const note = (x) => { log.push(x); console.log(JSON.stringify(x)); };
const watch = () => {
  window.__seen = [];
  const see = (x) => window.__seen.push(x);
  for (const t of ['keydown', 'click', 'pointerdown', 'pointerup', 'focusin'])
    document.addEventListener(t, (e) => see([t, e.key ?? '', e.detail ?? '', e.pointerType ?? '', e.screenX ?? '', (e.target.innerText || e.target.id || e.target.name || e.target.tagName || '').slice(0, 30), navigator.userActivation.hasBeenActive]), true);
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...a) { see(['SOUND', this.buffer.duration.toFixed(1)]); return start.apply(this, a); };
  const get = navigator.mediaDevices?.getUserMedia;
  if (get) navigator.mediaDevices.getUserMedia = function (...a) { see(['MICROPHONE ASKED']); return get.apply(this, a); };
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function walk(name, path, keys, prepare) {
  const browser = await chromium.launch({ headless: false, args: ['--force-renderer-accessibility'] });
  const context = await browser.newContext({ locale: 'uk-UA', permissions: ['microphone'] });
  await context.addInitScript(watch);
  if (prepare) await context.addInitScript(prepare);
  const page = await context.newPage();
  await nvda.start();
  try {
    await page.goto(site.url + path);
    await page.bringToFront();
    await pause(3000);
    note({ walk: name, title: await page.title(), start: await nvda.spokenPhraseLog(), seen: await page.evaluate(() => window.__seen.splice(0)) });
    for (const key of keys) {
      await nvda.clearSpokenPhraseLog?.();
      const before = (await nvda.spokenPhraseLog()).length;
      if (nvda.keyboardCommands[key]) await nvda.perform(nvda.keyboardCommands[key]);
      else if (key.startsWith('type:')) await nvda.type(key.slice(5));
      else await nvda.press(key);
      await pause(900);
      note({ key, said: (await nvda.spokenPhraseLog()).slice(before), seen: await page.evaluate(() => window.__seen.splice(0)), url: page.url().replace(site.url, ''), focus: await page.evaluate(() => (document.activeElement.innerText || document.activeElement.tagName).slice(0, 40)) });
    }
    mkdirSync('out', { recursive: true });
    await page.screenshot({ path: `out/${name}.png` });
  } catch (e) { note({ walk: name, error: String(e) }); }
  finally { await nvda.stop(); await browser.close(); }
}
const off = () => localStorage.setItem('sensepath.assistant', localStorage.getItem('sensepath.assistant') ?? 'off');
await walk('first-arrows', '/', ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter']);
await walk('first-enter', '/', ['Enter', 'moveToNextHeading']);
await walk('first-tab-tab-enter', '/', ['Tab', 'Tab', 'Enter', 'moveToNextHeading', 'ArrowDown']);
await walk('first-button-key', '/', ['moveToNextButton', 'moveToNextButton', 'Enter', 'moveToNextHeading']);
await walk('quiet-register', '/', ['moveToNextHeading', 'Tab', 'Enter', 'moveToNextHeading', 'moveToNextFormField', 'Enter', 'type:Olena', 'Tab', 'Tab', 'type:olena@example.com', 'Tab', 'Tab', 'Space', 'Tab', 'Enter', 'moveToNextHeading'], off);
writeFileSync('out/nvda.json', JSON.stringify(log, null, 1));
site.close();
process.exit(0);
