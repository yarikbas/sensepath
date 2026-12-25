// The mock-up itself: screens as data, one renderer, three ways of use (site voice, quiet, touch).
const DIGITS = ['один', 'два', 'три', 'чотири', "п'ять"];
const TENS = ['нуль', 'десять', 'двадцять', 'тридцять', 'сорок', "п'ятдесят", 'шістдесят', 'сімдесят', 'вісімдесят', "дев'яносто", 'сто'];
const SPEEDS = ['повільно', 'звичайно', 'швидко'];
const THINGS = ['Ключі', 'Гаманець', 'Телефон', 'Окуляри'];

function createProto(root, options = {}) {
  const events = { say() {}, press() {}, screen() {}, sound() {}, ...options };
  const fresh = () => ({ voice: false, signedIn: false, paired: false, own: null, volume: 60, speed: 1, money: true, home: true, mine: true, site: 1, phone: !!options.phone });
  let s = fresh(), now = 'start', heard = new Set(), said = [], timer, index = 0;

  const menu = () => [
    s.paired
      ? { t: 'Додати свою річ', go: 'thing' }
      : { t: "Під'єднати пристрій", go: 'pair' },
    { t: 'Що впізнає пристрій', go: 'items' },
    { t: 'Голос пристрою', go: 'sound' },
    { t: 'Допомога', go: 'help' },
    { t: 'Профіль', go: 'profile' },
  ];
  const onOff = (key, name) => ({
    t: name, on: () => s[key], act() { s[key] = !s[key]; turned(); say([`${name}: ${s[key] ? 'увімкнено' : 'вимкнено'}.`, 'Пристрій оновиться сам.']); },
  });

  /** A switch changes in place: replaced by a new element, a screen reader would lose it. */
  function turned() {
    view().items.forEach((x, i) => {
      if (!x.on) return;
      all()[i].setAttribute('aria-checked', x.on());
      all()[i].querySelector('b').textContent = x.on() ? 'увімкнено' : 'вимкнено';
    });
    el('.voice').setAttribute('aria-pressed', s.voice);
    el('footer').textContent = keysLine(view());
  }

  const screens = {
    start: () => ({
      title: 'Вітаємо в SensePath',
      text: 'SensePath вчить ваш пристрій впізнавати потрібні речі: ключі, гаманець, гроші.',
      items: [
        { t: 'Почати з голосом сайту', act: () => begin(true) },
        { t: 'Почати без голосу', hint: 'у мене своя програма читання', act: () => begin(false) },
      ],
      focus: 'item',
    }),
    email: () => ({
      step: 'Крок 1 з 2', title: 'Ваша електронна пошта',
      text: 'SensePath не є медичним виробом і не гарантує безпеки в дорозі. Надсилаючи пошту, ви підтверджуєте, що це розумієте.',
      field: { type: 'email', auto: 'email', check: (v) => /^\S+@\S+\.\S+$/.test(v) || 'Це не схоже на адресу пошти. Перевірте, чи є в ній знак равлика й крапка.' },
      items: [{ t: 'Надіслати лист', go: 'words' }],
      say: ['Крок перший із двох.', s.phone ? 'Напишіть свою електронну пошту і натисніть на клавіатурі «Далі».' : 'Напишіть свою електронну пошту і натисніть Enter.', 'SensePath не є медичним виробом і не гарантує безпеки в дорозі.', 'Надсилаючи пошту, ви підтверджуєте, що це розумієте.'],
    }),
    words: () => ({
      step: 'Крок 2 з 2', title: 'Три слова з листа',
      text: 'Лист надіслано. Три слова є вже в темі листа, відкривати його не треба. Напишіть їх або вставте.',
      note: 'У макеті лист не надсилається: підійдуть будь-які три слова.',
      field: { type: 'text', auto: 'one-time-code', check: (v) => v.trim().split(/[\s,]+/).length === 3 || 'Потрібні рівно три слова. Вони є в темі листа.' },
      items: [{ t: 'Увійти', act() { s.signedIn = true; open('home'); } }],
      back: 'email',
      say: ['Лист надіслано.', 'Крок другий із двох.', 'Три слова є в темі листа, відкривати його не треба.', s.phone ? 'Напишіть їх і натисніть на клавіатурі «Далі».' : 'Напишіть їх тут і натисніть Enter.'],
    }),
    home: () => {
      const status = s.paired ? 'Пристрій працює, усе оновлено.' : "Ви увійшли. Залишилося під'єднати пристрій.";
      return { title: 'Головна', text: status, items: menu(), say: [status, ...list(menu())], short: [status, ...list(menu()).slice(0, 1)] };
    },
    pair: () => ({
      title: "Під'єднати пристрій", text: 'Увімкніть пристрій і скажіть йому код: 4, 7, 2, 9. Сайт сам помітить, коли пристрій відповість.',
      note: 'У макеті пристрій «відповідає» сам за 12 секунд.',
      code: '4 7 2 9', items: [{ t: 'Повторити код', act: () => say(['Код: чотири, сім, два, девʼять.']) }], back: 'home',
      say: ['Увімкніть пристрій і скажіть йому код.', 'Код: чотири, сім, два, девʼять.', 'Далі нічого не натискайте: сайт сам скаже, коли пристрій відповість.'],
    }),
    paired: () => ({
      title: "Пристрій під'єднано", text: 'Стартовий набір речей він завантажить сам і скаже, коли буде готовий.',
      items: [{ t: 'Додати свою річ', go: 'thing' }, { t: 'На головну', go: 'home' }], back: 'home',
      say: ["Готово, пристрій під'єднано.", 'Стартовий набір речей він завантажить сам і скаже, коли буде готовий.', ...list([{ t: 'Додати свою річ' }, { t: 'На головну' }])],
    }),
    items: () => ({
      title: 'Що впізнає пристрій', text: 'Натисніть на набір, щоб увімкнути його або вимкнути. Зберігати не треба.',
      items: [{ t: 'Додати свою річ', go: 'thing' }, ...(s.own ? [onOff('mine', 'Мої речі')] : []), onOff('money', 'Гроші'), onOff('home', 'Побутові речі')], back: 'home',
    }),
    thing: () => {
      const items = [...THINGS.map((t) => ({ t, act() { s.own = t; open('photos'); } })), { t: 'Інша річ', go: 'other' }];
      return { step: 'Крок 1 з 2', title: 'Яку річ додати?', items, back: 'home', say: ['Крок перший із двох.', 'Яку річ додати?', ...list(items)] };
    },
    other: () => ({
      step: 'Крок 1 з 2', title: 'Як називається річ?', field: { type: 'text', check: (v) => v.trim() !== '' || 'Напишіть назву речі.' },
      items: [{ t: 'Далі', act(v) { s.own = v; open('photos'); } }], back: 'thing',
      say: ['Напишіть назву речі і натисніть Enter.'],
    }),
    photos: () => ({
      step: 'Крок 2 з 2', title: 'Три фото з різних боків', text: `${s.own}. Покладіть річ на стіл і зніміть з трьох боків. Додаючи фото, ви дозволяєте навчити на них свій пристрій.`,
      note: 'У макеті фото вважаються доданими одразу.',
      items: [{ t: s.phone ? 'Зробити фото' : 'Обрати фото', go: 'added' }, { t: 'Що буде з фото', go: 'privacy' }], back: 'thing',
      say: ['Крок другий із двох.', 'Покладіть річ на стіл і зніміть її з трьох боків.', 'Додаючи фото, ви дозволяєте навчити на них свій пристрій.', ...list([{ t: s.phone ? 'Зробити фото' : 'Обрати фото' }, { t: 'Що буде з фото' }])],
    }),
    privacy: () => ({
      title: 'Що буде з фото', text: 'Сайт прибере з фото місце зйомки, розмиє обличчя й видалить оригінал. Фото бачите ви, помічники з розмітки та адміністратор. Видалите річ, і фото зникнуть із сайту.',
      items: [{ t: 'Назад до фото', go: 'photos' }], back: 'photos',
    }),
    added: () => {
      const items = [{ t: 'На головну', go: 'home' }, { t: 'Додати ще одну річ', go: 'thing' }];
      return { title: 'Готово, річ додано', text: 'Річ добре видно на всіх трьох фото. Пристрій оновиться сам і скаже про це.', items, back: 'home',
        say: ['Готово, річ додано.', 'Її добре видно на всіх трьох фото.', 'Пристрій оновиться сам і скаже про це.', ...list(items)] };
    },
    sound: () => ({
      title: 'Голос пристрою', text: 'Змінюйте стрілками ліворуч і праворуч. Усе зберігається саме.', focus: 'item',
      items: [
        { t: 'Гучність', range: { key: 'volume', min: 10, max: 100, step: 10, words: (v) => TENS[v / 10], shown: (v) => `${v} %` } },
        { t: 'Швидкість', range: { key: 'speed', min: 0, max: 2, step: 1, words: (v) => SPEEDS[v], shown: (v) => SPEEDS[v] } },
      ],
      back: 'home',
      say: [`Гучність: ${TENS[s.volume / 10]}.`, s.phone ? 'Змінити: проведіть пальцем угору або вниз.' : 'Змінити: стрілки ліворуч і праворуч.', 'Усе зберігається саме.', s.phone ? 'Швидкість: проведіть праворуч.' : 'Швидкість: стрілка вниз.'],
    }),
    help: () => ({
      title: 'Що сталося?', text: 'Відповість людина. Відповідь чекатиме на головній сторінці й прийде на пошту.',
      field: { type: 'text', check: (v) => v.trim() !== '' || 'Напишіть, що сталося.' },
      items: [{ t: 'Надіслати', go: 'sent' }], back: 'home',
      say: [s.phone ? 'Напишіть, що сталося, і натисніть на клавіатурі «Далі».' : 'Напишіть, що сталося, і натисніть Enter.', 'Відповість людина.'],
    }),
    sent: () => ({
      title: 'Повідомлення надіслано', text: 'Відповідь чекатиме на головній сторінці й прийде на пошту.', items: [{ t: 'На головну', go: 'home' }], back: 'home',
      say: ['Повідомлення надіслано.', 'Відповідь чекатиме на головній сторінці й прийде на пошту.', ...list([{ t: 'На головну' }])],
    }),
    profile: () => {
      const items = [
        { t: 'Голос сайту', on: () => s.voice, act: toggleVoice },
        { t: 'Вийти', act() { const { phone } = s; s = fresh(); s.phone = phone; heard = new Set(); open('start'); } },
      ];
      return { title: 'Профіль', text: 'Підписка діє до 24 січня.', items, back: 'home', say: ['Підписка діє до двадцять четвертого січня.', ...list(items)] };
    },
  };

  /** The name first, the key after it: people wait for the name and then need the key. */
  function list(items) {
    if (s.phone) return items.map((x, i) => (i === 0 ? `${x.t}: торкніться двічі.` : `${x.t}.`));
    return items.map((x, i) => `${x.t}: ${i === 0 ? 'Enter' : DIGITS[i]}.`);
  }

  function say(texts, kind = 'site') {
    if (!s.voice && kind === 'site') return;
    said = texts;
    events.say(texts, kind, s.site);
  }

  const view = () => screens[now]();
  const el = (selector) => root.querySelector(selector);
  const all = () => [...root.querySelectorAll('[data-i]')];

  function render(move = true) {
    const v = view();
    const kept = move ? null : root.ownerDocument.activeElement?.dataset?.i;
    const item = (x, i) => {
      if (x.range) {
        const r = x.range, value = s[r.key];
        return `<label class="range"><span>${x.t}</span><input type="range" data-i="${i}" min="${r.min}" max="${r.max}" step="${r.step}" value="${value}" aria-valuetext="${r.words(value)}"><output aria-hidden="true">${r.shown(value)}</output></label>`;
      }
      const state = x.on ? ` role="switch" aria-checked="${x.on()}"` : '';
      return `<button type="${v.field && i === 0 ? 'submit' : 'button'}" data-i="${i}"${state}><span>${x.t}${x.hint ? `<small>${x.hint}</small>` : ''}</span>${s.voice && !s.phone && now !== 'start' && !v.field && v.items.length > 1 ? `<kbd aria-hidden="true">${i ? i + 1 : 'Enter'}</kbd>` : ''}${x.on ? `<b aria-hidden="true">${x.on() ? 'увімкнено' : 'вимкнено'}</b>` : ''}</button>`;
    };
    const items = v.items.map(item);
    // The frame of the page stays: a screen reader then says only what is new.
    if (!el('form')) root.innerHTML = `
      <header><button type="button" class="voice">Голос сайту</button><span aria-hidden="true">SensePath</span></header>
      <main><form novalidate role="presentation"></form></main>
      <footer aria-hidden="true"></footer>`;
    el('.voice').setAttribute('aria-pressed', s.voice);
    el('footer').textContent = keysLine(v);
    el('form').innerHTML = `
        ${v.step ? `<p class="step" id="step">${v.step}</p>` : ''}
        <h1 tabindex="-1" id="title"${v.text ? ' aria-describedby="text"' : ''}>${v.field ? `<label for="field">${v.title}</label>` : v.title}</h1>
        ${v.text ? `<p id="text"></p>` : ''}
        ${v.code ? `<p class="code" aria-hidden="true">${v.code}</p>` : ''}
        ${v.field ? `<input id="field" type="${v.field.type}" autocomplete="${v.field.auto ?? 'off'}" enterkeyhint="next" aria-describedby="${v.step ? 'step ' : ''}text error"><p id="error" role="alert"></p>` : ''}
        ${items.length > 3 || (v.items[0].on ?? false) ? `<ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul>` : `<div class="few">${items.join('')}</div>`}
        ${v.note ? `<p class="note" aria-hidden="true">${v.note}</p>` : ''}`;
    if (v.text) el('#text').textContent = v.text;
    if (options.document) document.title = `${v.step ? v.step + '. ' : ''}${v.title} | SensePath`;
    if (kept !== null && kept !== undefined) all()[kept]?.focus();
    if (move) place(v);
    events.screen(now, { ...s });
  }

  function keysLine(v) {
    if (now === 'start') return s.phone ? 'Торкніться будь-де: сайт заговорить' : 'Будь-яка клавіша: сайт заговорить. Tab, Enter: без голосу';
    if (!s.voice) return 'Escape: крок назад';
    if (s.phone) return 'Провести праворуч: далі. Торкнутися двічі: натиснути. Провести ліворуч: назад у списку';
    if (v.items[0].range) return 'Стрілки ліворуч і праворуч: змінити. Угору і вниз: інше. Escape: крок назад';
    if (v.field) return 'Enter: далі. Стрілка вниз: повторити. Escape: крок назад';
    return `Enter: перше. ${v.items.length > 1 && !v.items[0].range ? `2${v.items.length > 2 ? '–' + v.items.length : ''}: решта. ` : ''}Пробіл: повторити. Escape: крок назад`;
  }

  /** Where the person starts: in the field, on the main button if the site reads aloud, else on the heading. */
  function place(v) {
    index = 0;
    if (v.field) options.late ? setTimeout(() => el('#field').focus(), options.late) : el('#field').focus();
    else if (s.voice || v.focus === 'item') all()[0].focus();
    else el('#title').focus();
  }

  function open(name) {
    clearTimeout(timer);
    now = name;
    const v = view();
    render();
    const full = v.say ?? [`${v.title}.`, ...(v.text ? [v.text] : []), ...list(v.items)];
    say(heard.has(name) && v.short ? v.short : full);
    if (s.voice) heard.add(name);
    if (name === 'pair') timer = setTimeout(answered, options.pairAfter ?? 12000);
  }
  function answered() { if (now !== 'pair') return; s.paired = true; open('paired'); }

  function begin(voice) {
    s.voice = voice;
    now = 'email';
    render();
    if (voice) { say(['Вітаємо в SensePath!', s.phone ? 'Сайт говоритиме з вами. Замовкне він від дотику двома пальцями.' : 'Сайт говоритиме з вами. Замовкне він від клавіші Control.', ...view().say]); heard.add('email'); }
  }
  function toggleVoice() {
    s.voice = !s.voice;
    turned();
    if (s.voice) say(['Сайт говоритиме з вами.', ...(view().say ?? [])]); else events.say(['Голос сайту вимкнено.'], 'site', s.site);
    const b = el('.voice'); if (now !== 'profile') b.focus();
  }

  function press(i) {
    const v = view(), x = v.items[i];
    if (!x) return;
    if (v.field && i === 0) {
      const value = el('#field').value, result = v.field.check(value);
      if (result !== true) { el('#error').textContent = result; el('#field').setAttribute('aria-invalid', 'true'); el('#field').focus(); say([result]); return; }
      if (x.act) { x.act(value); return; }
    }
    if (x.range) return;
    if (x.act) x.act(); else open(x.go);
  }
  function step(by) {
    const items = view().items;
    index = Math.max(0, Math.min(items.length - 1, index + by));
    all()[index].focus();
    const x = items[index];
    say([x.range ? `${x.t}: ${x.range.words(s[x.range.key])}.` : x.on ? `${x.t}: ${x.on() ? 'увімкнено' : 'вимкнено'}.` : `${x.t}.`]);
  }
  function change(i, value) {
    const x = view().items[i], r = x.range;
    s[r.key] = Math.max(r.min, Math.min(r.max, value));
    const input = all()[i];
    input.value = s[r.key]; input.setAttribute('aria-valuetext', r.words(s[r.key])); input.nextElementSibling.textContent = r.shown(s[r.key]);
    say([`${x.t}: ${r.words(s[r.key])}.`]);
  }

  function key(event) {
    const k = event.key;
    if (['Shift', 'Alt', 'Meta', 'CapsLock'].includes(k) || event.altKey || event.metaKey) return;
    if (k === 'Control') { events.say([], 'stop', s.site); return; }
    if (event.ctrlKey) return;
    const inField = event.target.id === 'field';
    const digit = /^[1-5]$/.test(k) && !inField;
    if (!(inField && k.length === 1)) events.press(k);
    if (now === 'start') {
      if (k === 'Tab') return;
      const second = event.target.dataset?.i === '1';
      event.preventDefault();
      begin(!((k === 'Enter' || k === ' ') && second) && k !== 'Escape');
      return;
    }
    if (k === 'Escape') { event.preventDefault(); if (view().back) open(view().back); else events.say([], 'stop', s.site); return; }
    if (!s.voice) return; // the browser and the screen reader do the rest
    if (event.target.classList?.contains('voice')) return;
    if (digit) { event.preventDefault(); index = +k - 1; press(index); }
    else if (k === 'ArrowDown' && inField) { event.preventDefault(); say(view().say); }
    else if (k === 'ArrowDown') { event.preventDefault(); step(1); }
    else if (k === 'ArrowUp' && !inField) { event.preventDefault(); step(-1); }
    else if ((k === 'ArrowLeft' || k === 'ArrowRight') && event.target.type === 'range') {
      event.preventDefault();
      const r = view().items[event.target.dataset.i].range;
      change(+event.target.dataset.i, s[r.key] + (k === 'ArrowRight' ? r.step : -r.step));
    } else if (k === ' ' && !inField) { event.preventDefault(); say(said); }
    else if ((k === '+' || k === '-') && !inField) { event.preventDefault(); s.site = Math.max(1, Math.min(2, s.site + (k === '+' ? 0.25 : -0.25))); say(said); }
  }
  root.addEventListener('keydown', key);
  root.addEventListener('submit', (e) => { e.preventDefault(); press(0); });
  root.addEventListener('click', (e) => {
    if (e.target.closest('.voice')) { if (now === 'start') begin(true); else toggleVoice(); return; }
    const b = e.target.closest('button[data-i][type=button]');
    if (b) { index = +b.dataset.i; press(index); }
  });
  root.addEventListener('input', (e) => { if (e.target.type === 'range') change(+e.target.dataset.i, +e.target.value); });
  root.addEventListener('focusin', (e) => {
    if (e.target.dataset?.i) index = +e.target.dataset.i;
  });

  // Touch without a screen reader: the same gestures as TalkBack and VoiceOver, so nothing new to learn.
  const gesture = {
    next: () => step(1), previous: () => step(-1), up: () => range(1), down: () => range(-1),
    double: () => (now === 'start' ? begin(true) : press(index)), any: () => now === 'start' && begin(true),
  };
  const range = (by) => { const x = view().items[index]; if (x?.range) change(index, s[x.range.key] + by * x.range.step); };
  if (options.touch) {
    let from, last = 0;
    root.addEventListener('touchstart', (e) => { from = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: performance.now(), n: e.touches.length }; }, { passive: true });
    root.addEventListener('touchend', (e) => {
      const at = performance.now();
      if (!from || at - from.at < 20) return; // a screen reader presses by itself
      if (now === 'start') { if (!e.target.closest('[data-i="1"]')) { e.preventDefault(); events.press('дотик'); begin(true); } return; }
      if (!s.voice || e.target.closest('input,.voice')) return;
      e.preventDefault();
      if (from.n > 1) { events.say([], 'stop', s.site); return; }
      const dx = e.changedTouches[0].clientX - from.x, dy = e.changedTouches[0].clientY - from.y;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { events.press('помах'); dx > 0 ? gesture.next() : gesture.previous(); }
      else if (Math.abs(dy) > 50) { events.press('помах'); dy < 0 ? gesture.up() : gesture.down(); }
      else if (at - last < 400) { last = 0; events.press('подвійний дотик'); gesture.double(); }
      else last = at;
    });
  }

  function reset(state = {}, screen = 'start') {
    clearTimeout(timer);
    s = { ...fresh(), ...state }; heard = new Set(state.voice && state.paired ? ['home'] : []); said = [];
    open(screen);
  }
  render(options.autofocus !== false);
  return { reset, answered, gesture, key, screen: () => now, state: () => s, texts: screens, focusStart: () => place(view()) };
}
globalThis.createProto = createProto;
