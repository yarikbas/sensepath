/**
 * Counts what a person has to press for the same six tasks on the built site and in the mock-up,
 * and for the whole first setup in the mock-up:
 *   node usability/measure.mjs <folder with the build> [measurements.json]
 *
 * Rules, the same for both: a task starts on the first page after it has been read and ends when
 * there is nothing left to press; a change counts as made when it is on its way to the device.
 * Typed letters and the file window of the system are not counted. On a keyboard only Tab, Space
 * and Enter are used on the site and with a screen reader; a person who knows the quick keys of
 * NVDA needs fewer. On a phone every element that TalkBack stops at costs one swipe, and pressing
 * costs one more touch. All presses are real ones in Chromium; swipes are counted from the page.
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startSite } from './mock-site.mjs';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('@playwright/test'));
} catch {
  ({ chromium } = createRequire('/')('playwright'));
}
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json' };
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const PHOTOS = ['1', '2', '3'].map((x) => ({ name: `${x}.png`, mimeType: 'image/png', buffer: PNG }));
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// ---- the site ---------------------------------------------------------------------------------------
const update = ['menu:Конфігурація', 'Моя модель', 'Поточн', 'Оновити пристрій'];
/** What the person looks for, in order. `=text` is typed, `photos` answers the file window. */
const SITE = {
  A: ['без голосового', 'Реєстрація|Створити акаунт', 'field:^Ім', '=Олена', 'field:^Ел.*пошта', '=olena@example.com', 'check:розумію', 'Зареєструватися', 'field:слов|парол', '=яблуко річка вікно', 'Підтвердити|Увійти|Далі|Готово'],
  B: ["Прив.язати", 'Отримати код'],
  C: ['menu:Конфігурація', 'Голос і керування', 'slider:Гучність', 'Зберегти', ...update],
  D: ['Додати власний', 'field:Назва', '=Мої ключі', 'check:^Ключі', 'Зберегти|Створити|Далі', 'Погоджуюся', 'photos:Додати фото|Завантажити', 'Предмет готовий', ...update],
  E: ['menu:Конфігурація', 'Моя модель', 'Поточн', 'Прибрати.*Телефон', 'Оновити пристрій'],
  F: ['Підтримка', 'field:Тема', '=Пристрій', 'field:Що сталося', '=Пристрій не вмикається', 'Надіслати'],
};
const nameOf = () => {
  const e = document.activeElement;
  return !e.matches('a,button,input,select,textarea') ? '' : (e.getAttribute('aria-label') || e.innerText || e.labels?.[0]?.innerText || e.tagName).trim().replace(/\s+/g, ' ');
};
/** Every place where TalkBack stops, in the order of the page; the last one is where the focus is. */
const stops = () => {
  const list = [];
  const walk = (e) => {
    if (!e.checkVisibility({ visibilityProperty: true }) || e.closest('[aria-hidden=true]')) return;
    if (e.matches('a,button,input,select,textarea,h1,h2,h3,p,dt,dd,td,th,legend')) {
      const name = (e.getAttribute('aria-label') || e.innerText || e.labels?.[0]?.innerText || '').trim().replace(/\s+/g, ' ');
      if (name) list.push({ name, press: e.matches('a,button,input,select,textarea'), h1: e.matches('h1'), here: e === document.activeElement });
      if (!e.matches('p,td,th')) return;
    }
    for (const child of e.children) walk(child);
  };
  walk(document.body);
  return list;
};

async function onSite(browser, folder, task, phone) {
  const site = await startSite(folder);
  const context = await browser.newContext({ locale: 'uk-UA' });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  if (task !== 'A') {
    await context.addInitScript(() => {
      localStorage.setItem('sensepath.refreshToken', 'r1');
      localStorage.setItem('sensepath.assistant', 'off');
    });
  }
  await fetch(`${site.url}/mock/reset?${task === 'A' ? 'packages=0&devices=0' : task === 'B' ? 'devices=0' : ''}`);
  await page.goto(site.url);
  await pause(1200);
  let count = 0;
  const steps = [];
  const seek = async (wanted) => {
    let presses = 0;
    // The page may still be on its way: what is looked for has to be there before Tab is pressed.
    await page.waitForFunction((source) => [...document.querySelectorAll('a,button,input,select,textarea')].some((e) => e.checkVisibility() && new RegExp(source, 'i').test((e.getAttribute('aria-label') || e.innerText || e.labels?.[0]?.innerText || '').trim().replace(/\s+/g, ' '))), wanted.source);
    await pause(250);
    if (phone) {
      const list = await page.evaluate(stops);
      const from = Math.max(0, list.findIndex((x) => x.here), list.findIndex((x) => x.h1 && !list.some((y) => y.here)));
      let at = list.findIndex((x, i) => i >= from && x.press && wanted.test(x.name));
      // The menu is above the heading: the person goes back, element by element.
      if (at < 0) at = list.findIndex((x) => x.press && wanted.test(x.name));
      if (at < 0) throw new Error(`no ${wanted} in ${list.map((x) => x.name.slice(0, 30)).join(' | ')}`);
      // Or touches the top of the page and goes on from there, whichever is shorter.
      presses = Math.min(Math.abs(at - from), at + 1);
      await page.evaluate((source) => {
        const wanted = new RegExp(source, 'i');
        const all = [...document.querySelectorAll('a,button,input,select,textarea')].filter((e) => e.checkVisibility({ visibilityProperty: true }) && !e.closest('[aria-hidden=true]'));
        const from = all.indexOf(document.activeElement);
        const fits = (e) => wanted.test((e.getAttribute('aria-label') || e.innerText || e.labels?.[0]?.innerText || '').trim().replace(/\s+/g, ' '));
        (all.find((e, i) => i >= from && fits(e)) ?? all.find(fits)).focus();
      }, wanted.source);
    } else {
      for (; !wanted.test(await page.evaluate(nameOf)); presses++) {
        if (presses === 60) throw new Error(`no ${wanted} on ${page.url()}`);
        await page.keyboard.press('Tab');
      }
    }
    count += presses;
    return presses;
  };
  try {
    for (const step of SITE[task]) {
      if (step.startsWith('=')) {
        await page.keyboard.type(step.slice(1));
        continue;
      }
      const [, kind, words] = /^(?:(menu|field|check|slider|photos):)?(.*)$/.exec(step);
      const before = count;
      await seek(new RegExp(words, 'i'));
      if (kind === 'slider') {
        await page.keyboard.press('ArrowRight');
        count++;
      } else if (kind === 'check') {
        await page.keyboard.press('Space');
        count++;
      } else if (kind === 'photos') {
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')]);
        count++;
        await chooser.setFiles(PHOTOS);
        await pause(800);
      } else if (kind === 'field') {
        // On a phone the field has to be opened with a touch before anything can be typed.
        if (phone) count++;
      } else {
        await page.keyboard.press('Enter');
        count++;
      }
      steps.push([words, count - before]);
      await pause(700);
    }
  } catch (error) {
    steps.push([`FAILED: ${error.message}`, 0]);
    count = null;
  }
  const end = new URL(page.url()).pathname;
  await context.close();
  site.close();
  return { count, steps: [...steps, [`end: ${end}`, 0]] };
}

// ---- the mock-up ------------------------------------------------------------------------------------
const WORKS = { signedIn: true, paired: true, level: 1 };
/** The item the person wants on each page; 0 is the main one, no entry means the end of the task. */
const MOCK = {
  A: { from: null, want: { start: 0, welcome: 0, email: 0, words: 0 } },
  B: { from: { signedIn: true, level: 1 }, want: { home: 'Підключити пристрій', pair: 'answered' } },
  C: { from: WORKS, want: { home: 'Змінити гучність', volume: (s) => (s.volume === 60 ? 'Гучніше' : undefined) } },
  D: { from: WORKS, want: { home: 'Додати власну річ', kind: 'Ключі', name: 0, consent: 'Дозволяю', photo: 0, saved: 'Оновити пристрій зараз' } },
  E: { from: WORKS, want: { home: 'Конфігурація пристрою', config: 'Що розпізнає пристрій', recognise: 'Поточні предмети', current: (s) => (s.ready.Телефон ? 'Телефон' : undefined) } },
  F: { from: WORKS, want: { home: 'Допомога', help: 'Звернення до підтримки', support: 0 } },
  // From the first page to the main menu, always the first answer, with the first lesson.
  setup: { from: null, want: { start: 0, welcome: 0, email: 0, words: 0, pair: 'answered', choose: 0, tune: 0, check: 0, first: 0, lesson: 0, level: 0 } },
  // The same without the lesson.
  short: { from: null, want: { start: 0, welcome: 0, email: 0, words: 0, pair: 'answered', choose: 0, tune: 0, check: 0, first: 'Завершити налаштування', level: 0 } },
};
const TYPED = { email: 'olena@example.com', words: 'яблуко річка вікно', support: 'Пристрій не вмикається' };

async function onMockup(browser, url, task, phone, voice, seconds, level) {
  const context = await browser.newContext({ locale: 'uk-UA', hasTouch: phone, isMobile: phone, ...(phone ? { viewport: { width: 390, height: 844 } } : {}) });
  const page = await context.newPage();
  await page.goto(url);
  const { from, want } = MOCK[task];
  await page.evaluate(
    ([from, voice, phone, level]) => {
      window.heard = [];
      proto.listen((texts) => heard.push(...texts));
      proto.reset({ ...from, phone, voice: from ? voice : false, ...(level === undefined ? {} : { level }) }, from ? 'home' : 'start');
    },
    [from, voice, phone, level],
  );
  let count = 0;
  const steps = [];
  const press = async (key) => {
    await page.keyboard.press(key);
    count++;
  };
  for (let i = 0; i < 30; i++) {
    const { now, state, items, here, blocks, next } = await page.evaluate(() => ({ now: proto.screen(), state: proto.state(), items: proto.items(), here: document.activeElement.dataset.i, blocks: [...document.querySelectorAll('section')].map((x) => x.querySelectorAll('[data-i]').length), next: !!document.querySelector('.next') }));
    const rule = want[now];
    const wanted = typeof rule === 'function' ? rule(state) : rule;
    if (wanted === undefined) break;
    if (wanted === 'answered') {
      await page.evaluate(() => proto.answered());
      continue;
    }
    const before = count;
    // Those who have their own screen reader choose the second button of the first page.
    const at = now === 'start' ? Number(!voice) : wanted === 0 ? 0 : items.indexOf(wanted);
    const field = await page.evaluate(() => { const e = document.querySelector('#field'); return e && { empty: !e.value }; });
    if (field?.empty) await page.keyboard.type(TYPED[now]);
    if (phone && !voice) {
      // TalkBack: from the place of the focus, element by element. "Next" of the phone's keyboard sends a field.
      const list = await page.evaluate(stops);
      const start = now === 'start' ? 0 : Math.max(0, list.findIndex((x) => x.here));
      const target = list.findIndex((x, j) => j >= start && x.press && x.name.startsWith(items[at]));
      count += field ? 1 : target - start + 1;
      await page.evaluate((i) => { const e = document.querySelector('#field') ?? document.querySelector(`[data-i="${i}"]`); if (e.id === 'field') e.form.requestSubmit(); else e.click(); }, at);
    } else if (phone) {
      if (now === 'start') await page.evaluate(() => proto.gesture.any());
      else {
        // Item by item, or over the first group with a swipe down, whichever is shorter.
        const first = blocks[0] + Number(next), over = blocks.length > 1 && at >= first && !field;
        if (over) { await page.evaluate(() => proto.gesture.block()); count++; }
        const moves = field ? 0 : over ? at - first + 1 : at - (here === undefined ? -1 : Number(here));
        for (let j = 0; j < moves; j++) await page.evaluate(() => proto.gesture.next());
        count += moves;
        await page.evaluate(() => proto.gesture.double());
      }
      count++;
    } else {
      const digit = voice && (await page.evaluate((i) => document.querySelector(`[data-i="${i}"] kbd`)?.textContent, at));
      if (now === 'start') {
        if (!voice) await press('Tab');
        await press('Enter');
      } else if (field) await press('Enter');
      else if (digit) await press(digit);
      else {
        while ((await page.evaluate(() => document.activeElement.dataset.i)) !== String(at)) await press(voice ? 'ArrowDown' : 'Tab');
        await press('Enter');
      }
    }
    steps.push([now, count - before]);
    await pause(80);
  }
  await pause(6300); // the answer of the device is said a little later
  const heard = await page.evaluate(() => heard);
  const lost = heard.filter((x) => !(x in seconds));
  if (lost.length) throw new Error(`no recording: ${lost.join(' | ')}`);
  await context.close();
  return { count, steps, seconds: Math.round(heard.reduce((sum, x) => sum + seconds[x] + 0.18, 0)) };
}

/** The file window opens late now and then while several browsers share the machine. */
async function siteCount(browser, task, phone) {
  let result;
  for (let i = 0; i < 4 && !result?.count; i++) result = await onSite(browser, process.argv[2], task, phone);
  return result;
}

// ---- both -------------------------------------------------------------------------------------------
const folder = new URL('./mockup/', import.meta.url);
const server = createServer((request, response) => {
  try {
    const name = request.url.split('?')[0].slice(1);
    response.setHeader('content-type', TYPES[name.split('.').pop()] ?? 'text/plain');
    response.end(readFileSync(new URL(name, folder)));
  } catch {
    response.statusCode = 404;
    response.end();
  }
}).listen(0);
const url = `http://localhost:${server.address().port}/index.html`;
const seconds = JSON.parse(readFileSync(new URL('seconds.json', folder)));
const browser = await chromium.launch();
const out = { keyboard: {}, phone: {}, seconds: { keyboard: {}, phone: {} }, steps: {} };
const jobs = [];
for (const kind of ['keyboard', 'phone']) {
  for (const task of Object.keys(MOCK)) {
    jobs.push(async () => {
      const phone = kind === 'phone';
      const [site, reader, voice, full, brief] = await Promise.all([
        !SITE[task] ? { count: null, steps: [] } : siteCount(browser, task, phone),
        onMockup(browser, url, task, phone, false, seconds),
        onMockup(browser, url, task, phone, true, seconds),
        MOCK[task].from && onMockup(browser, url, task, phone, true, seconds, 0),
        MOCK[task].from && onMockup(browser, url, task, phone, true, seconds, 2),
      ]);
      out[kind][task] = [site.count, reader.count, voice.count];
      // Detailed, ordinary, brief. The first visit is always detailed.
      out.seconds[kind][task] = MOCK[task].from ? [full.seconds, voice.seconds, brief.seconds] : [voice.seconds];
      out.steps[`${kind} ${task}`] = { site: site.steps, reader: reader.steps, voice: voice.steps };
    });
  }
}
await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await jobs.shift()(); }));
await browser.close();
server.close();
for (const kind of ['keyboard', 'phone']) for (const task of Object.keys(MOCK)) console.log(kind, task, ...out[kind][task], `${out.seconds[kind][task].join('/')} s`);
const order = (x) => Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)));
const result = { how: 'Рахувала програма: ті самі шість завдань (setup і short: усе перше налаштування, з уроком і без нього), від першої сторінки до моменту, коли зміна пішла на пристрій. На клавіатурі це Tab, Пробіл і Enter; хто знає швидкі клавіші NVDA, натисне менше і там, і там.', keyboard: order(out.keyboard), phone: order(out.phone), seconds: { keyboard: order(out.seconds.keyboard), phone: order(out.seconds.phone) }, steps: order(out.steps) };
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(result, null, 1));
