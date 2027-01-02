/**
 * Walks through what a person with a device does, on the built site with made-up answers:
 *   node usability/walk.mjs <folder with the build> [task] [--say] [--nvda] [--part=1/4]
 *
 * Every task is done twice. With the voice of the site the person presses only the key that the site
 * names (a digit, or Enter from a field). With an own screen reader the person goes on with Tab and Enter. Typed
 * letters and the file window of the system are not counted. `--say` prints what the site says too.
 * It fails when something cannot be reached or when the site is silent after a key.
 * `--nvda` does the walk with an own reader through NVDA (Windows) and prints what NVDA says, and
 * `--part` takes every fourth task, so that several machines can share them.
 */
import { createRequire } from 'node:module';
import { crc32, deflateSync } from 'node:zlib';
import { startSite } from './mock-site.mjs';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('@playwright/test'));
} catch {
  ({ chromium } = createRequire('/')('playwright'));
}
/** A chessboard: the site asks to take a dark or a blurred photo again. */
const PNG = (() => {
  const side = 64;
  const rows = Array.from({ length: side }, (_, y) =>
    Buffer.from([0, ...Array.from({ length: side }, (_, x) => (((x >> 3) + (y >> 3)) % 2 ? 230 : 40))]),
  );
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const ends = Buffer.alloc(8);
    ends.writeUInt32BE(data.length, 0);
    ends.writeUInt32BE(crc32(body), 4);
    return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)]);
  };
  const header = Buffer.from([0, 0, 0, side, 0, 0, 0, side, 8, 0, 0, 0, 0]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
})();
const PHOTOS = ['1', '2', '3', '4', '5', '6'].map((x) => ({ name: `${x}.png`, mimeType: 'image/png', buffer: PNG }));
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** What the person looks for, in order. `=text` is typed, `>` changes a slider, `wait` is for what the site says by itself, `<` stands above (Shift+Tab), `photos` answers the file window. */
const TASKS = {
  'create an account': ['з голосовим', 'Ні, зареєструватися', '=Олена', 'Далі', '=olena@example.com', 'Далі', '=Parol-2026', 'Далі', 'Погоджуюся', '=яблуко річка вікно', 'Увійти'],
  'sign in': ['з голосовим', 'Так, увійти', '=olena@example.com', 'Далі', '=Parol-2026', 'Надіслати', '=яблуко річка вікно', 'Увійти'],
  'first configuration': ['Мої конфігурації', 'Нова конфігурація', 'Далі', 'Речі вдома', 'Зберегти'],
  'connect the device': ['Під.єднати пристрій', 'Під.єднати SensePath'],
  'load a configuration': ['Мій пристрій', 'Завантажити конфігурацію', 'Дім'],
  louder: ['Мій пристрій', 'Голос і керування', 'Гучність', '>', 'Зберегти'],
  joystick: ['Мій пристрій', 'Голос і керування', 'Джойстик'],
  'is there an umbrella': ['конфігурації', 'Каталог', '=парасоля', 'Перевірити'],
  'find the umbrella': ['конфігурації', 'Дім', 'Додати річ', '=парасоля', 'Додати', 'Зберегти'],
  'be silent about the phone': ['конфігурації', 'Дім', 'Переглянути', 'Телефон', 'Зберегти'],
  'own keys': ['Додати свій предмет', '=Мої ключі', 'Далі', 'Саме моя', 'Так', 'photos:Додати фото', 'Додати в конфігурацію', 'Зберегти'],
  'hear the answer of support': ['Мій пристрій', 'wait', '<^Відкрити$'],
  'ask for help': ['Підтримка', 'Нове', '=Пристрій не вмикається', 'Надіслати', 'На головну'],
  'read a frequent question': ['Підтримка', 'Часті питання', 'без інтернету'],
  'say that the answer helped': ['Підтримка', 'Мої звернення', 'Не приходить лист', 'Так, допомогла'],
  pay: ['Профіль', 'Підписка', 'Оплатити підписку', 'Оплатити'],
  'set a password': ['з голосовим', 'Так, увійти', 'Відновити пароль', '=olena@example.com', 'Надіслати', '=яблуко річка вікно', 'Далі', '=Parol-2026', 'Зберегти'],
  'delete the account': ['Профіль', 'Видалення', 'Надіслати', '=яблуко річка вікно', 'Так, видалити'],
};
const GUEST = ['create an account', 'sign in', 'set a password'];

/** A browser that says and hears at once and writes down every word. */
const fakeSpeech = () => {
  window.said = [];
  const voice = { lang: 'uk-UA', name: 'uk', localService: true, default: true, voiceURI: 'uk' };
  const synth = new EventTarget();
  Object.assign(synth, {
    speaking: false,
    pending: false,
    getVoices: () => [voice],
    cancel() {},
    resume() {},
    speak(u) {
      window.said.push(u.text);
      setTimeout(() => (u.onstart?.({}), u.onend?.({})), 5);
    },
  });
  Object.defineProperty(window, 'speechSynthesis', { value: synth });
  window.SpeechSynthesisUtterance = function (text) {
    this.text = text;
  };
  window.webkitSpeechRecognition = window.SpeechRecognition = function () {
    this.start = () => {};
    this.stop = this.abort = () => setTimeout(() => this.onend?.({}), 5);
  };
};

const controls = 'a, button, input, select, textarea, label, mat-checkbox';
const nameOf = (e) => (e.getAttribute('aria-label') || e.innerText || e.labels?.[0]?.innerText || '').trim().replace(/\s+/g, ' ');

async function walk(browser, folder, task, ownReader) {
  const site = await startSite(folder);
  const context = await browser.newContext({ locale: 'uk-UA', permissions: ['microphone'], reducedMotion: 'reduce' });
  await context.route('**/voice/uk/**', (route) => route.abort());
  await context.addInitScript(fakeSpeech);
  if (!GUEST.includes(task)) {
    await context.addInitScript((own) => {
      if (localStorage.getItem('sensepath.refreshToken')) return;
      localStorage.setItem('sensepath.refreshToken', 'r1');
      localStorage.setItem('sensepath.assistant', own ? 'off' : 'on');
      if (!own) localStorage.setItem('sensepath.narration', 'on');
    }, ownReader);
  }
  const page = await context.newPage();
  await nvda?.start();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fetch(`${site.url}/mock/reset?${GUEST.includes(task) || task === 'first configuration' ? 'new=1' : task.startsWith('connect') ? 'devices=0' : /^(hear|say)/.test(task) ? 'news=1' : ''}`);
  const lines = [];
  const listen = async () => {
    // The site speaks when the page is drawn; with an own reader it is silent, so there is no sign of that.
    if (nvda) {
      await pause(2000);
      lines.push(...nvda.said().map((x) => `      ${x}`));
      return true;
    }
    if (ownReader) await pause(500);
    else await page.waitForFunction(() => window.said.length, null, { timeout: 4000 }).catch(() => {});
    for (let before = -1, now = 0; before !== now && !ownReader; ) {
      await pause(350);
      [before, now] = [now, await page.evaluate(() => window.said.length)];
    }
    const said = await page.evaluate(() => window.said.splice(0));
    if (said.length) lines.push(`      ${said.join(' ')}`);
    return said.length > 0;
  };
  let presses = 0;
  const press = async (key) => {
    await (nvda ?? page.keyboard).press(key);
    presses++;
    if (nvda) {
      await pause(300);
      lines.push(`   ${key}`, ...nvda.said().map((x) => `      ${x}`));
    }
  };
  /** A page that loads slowly is not a mistake: a person would wait for it, too. */
  const tabTo = async (reached, wanted, key = 'Tab') => {
    const before = presses;
    for (let n = 0, waits = 0; !(await reached()); n++) {
      if (n === 40) {
        if (waits++ === 3) throw new Error(`Tab does not reach ${wanted} on ${page.url()}`);
        await pause(1500);
        [n, presses] = [0, before];
      }
      await press(key);
    }
  };
  try {
    await page.goto(site.url);
    await page.locator('main a, .welcome button').first().waitFor();
    if (nvda) await page.bringToFront();
    await listen();
    for (const [i, step] of TASKS[task].entries()) {
      if (step.startsWith('=')) {
        const isField = await page.evaluate(() => document.activeElement.matches('input, textarea'));
        if (ownReader) await tabTo(() => page.evaluate(() => document.activeElement.matches('input:not([type=radio]), textarea')), 'a field');
        if (!ownReader && !isField) throw new Error(`the cursor is not in a field for "${step}"`);
        await page.keyboard.type(step.slice(1));
        lines.push(`   ${step}`);
        if (nvda) await listen();
        continue;
      }
      if (step === 'wait') {
        await pause(1500);
        await listen();
        continue;
      }
      if (step === '>') {
        if (ownReader) await tabTo(() => page.evaluate(() => document.activeElement.matches('input[type=range]')), 'a slider');
        await press('ArrowRight');
        lines.push('   ArrowRight');
        await listen();
        continue;
      }
      const isPhotos = step.startsWith('photos:');
      const isAbove = step.startsWith('<');
      const wanted = isPhotos ? step.slice(7) : isAbove ? step.slice(1) : i === 0 && ownReader && GUEST.includes(task) ? 'без голосового' : step;
      const chooser = isPhotos ? page.waitForEvent('filechooser') : null;
      if (ownReader) {
        const reached = () => page.evaluate(([source, name]) => {
          const e = document.activeElement;
          return e.matches('a, button, input, select, textarea') && new RegExp(source, 'i').test(new Function(`return ${name}`)()(e));
        }, [wanted, nameOf.toString()]);
        await tabTo(reached, `"${wanted}"`, isAbove ? 'Shift+Tab' : 'Tab');
        await press((await page.evaluate(() => document.activeElement.type === 'checkbox')) ? 'Space' : 'Enter');
        lines.push(`   ${wanted}`);
      } else {
        const key = await page.evaluate(([source, all, name]) => {
          const nameOf = new Function(`return ${name}`)();
          const wanted = new RegExp(source, 'i');
          const found = [...document.querySelectorAll('[data-key]')].find((e) => e.checkVisibility() && wanted.test(nameOf(e)));
          return found?.dataset.key ?? null;
        }, [wanted, controls, nameOf.toString()]);
        if (key) await press(key);
        else {
          // From a field the arrow leads to the other buttons.
          const reached = () => page.evaluate(([source, name]) => new RegExp(source, 'i').test(new Function(`return ${name}`)()(document.activeElement)), [wanted, nameOf.toString()]);
          for (let n = 0; !(await reached()); n++) {
            if (n === 9) throw new Error(`no key for "${wanted}" on ${page.url()}`);
            await press('ArrowDown');
          }
          await press('Enter');
        }
        lines.push(`   ${key ?? 'ArrowDown, Enter'}: ${wanted}`);
      }
      if (chooser) {
        await (await chooser).setFiles(PHOTOS);
        await pause(900);
      }
      const spoke = await listen();
      if (!ownReader && !spoke) throw new Error(`silence after "${wanted}" on ${page.url()}`);
    }
    if (errors.length) throw new Error(errors[0]);
  } catch (error) {
    lines.push(`   FAILED: ${error.message}`);
    lines.push(`   on the screen: ${await page.evaluate(() => document.body.innerText).catch(() => 'nothing')}`);
    presses = null;
  }
  lines.push(`   ends on ${page.url().replace(site.url, '')}`);
  await nvda?.stop();
  await context.close();
  site.close();
  return { presses, lines };
}

const [folder, ...rest] = process.argv.slice(2);
const only = rest.find((x) => !x.startsWith('--'));
const [part, parts] = (rest.find((x) => x.startsWith('--part='))?.slice(7) ?? '1/1').split('/').map(Number);
const nvda = rest.includes('--nvda') ? await import('./nvda.mjs') : null;
const browser = await chromium.launch({
  headless: !nvda,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    // The browser of a Ukrainian: an English one offers to translate every page, and that window keeps the Tab key.
    '--lang=uk',
    ...(nvda ? ['--force-renderer-accessibility'] : []),
  ],
});
const tasks = Object.keys(TASKS)
  .filter((task) => !only || task.includes(only))
  .filter((_, i) => i % parts === part - 1);
const queue = tasks.flatMap((task) => (nvda ? [[task, true]] : [[task, false], [task, true]]));
const results = {};
await Promise.all(
  (nvda ? [1] : [1, 2, 3]).map(async () => {
    for (let job; (job = queue.shift()); ) results[job.join()] = await walk(browser, folder, ...job);
  }),
);
await browser.close();
for (const task of nvda ? tasks : []) {
  const { presses, lines } = results[`${task},true`];
  console.log(`${task}: ${presses ?? 'FAILED'}\n${lines.join('\n')}`);
  if (presses === null) process.exitCode = 1;
}
for (const task of nvda ? [] : tasks) {
  const [voice, reader] = [results[`${task},false`], results[`${task},true`]];
  console.log(`${task}: with the voice of the site ${voice.presses ?? 'FAILED'}, with an own reader ${reader.presses ?? 'FAILED'}`);
  if (rest.includes('--say') || voice.presses === null) console.log(voice.lines.join('\n'));
  if (reader.presses === null) console.log(reader.lines.join('\n'));
  if (voice.presses === null || reader.presses === null) process.exitCode = 1;
}
