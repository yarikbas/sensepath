// The mock-up itself: screens as data, one renderer. Nothing is sent anywhere.
const NUMBERS = ['один', 'два', 'три', 'чотири', "п'ять"];
const TENS = ['нуль', 'десять', 'двадцять', 'тридцять', 'сорок', "п'ятдесят", 'шістдесят', 'сімдесят', 'вісімдесят', "дев'яносто", 'сто'];
const SPEEDS = ['повільно', 'звичайно', 'швидко'];
const NAMES = { Ключі: 'Мої ключі', Гаманець: 'Мій гаманець', Телефон: 'Мій телефон', Окуляри: 'Мої окуляри' };
/** The same five places under the same five keys, whatever the device is doing. */
const MENU = [
  { t: 'Мої речі', go: 'things' },
  { t: 'Додати річ', go: 'kind' },
  { t: 'Голос і керування', go: 'sound' },
  { t: 'Мій пристрій', go: 'device' },
  { t: 'Допомога', go: 'help' },
];
/** What can go wrong: chosen outside of the mock-up, so that every ending can be tried. */
const TROUBLES = {
  none: 'Усе гаразд',
  offline: 'Пристрій вимкнений',
  two: 'Пристроїв два, другий вимкнений',
  net: 'Зник інтернет',
  code: 'Пристрій не відповів на код',
  blur: 'Одне фото розмите',
  same: 'Два фото однакові',
  empty: 'На фото не видно речі',
  unknown: 'Модель не знає такої речі',
  build: 'Оновлення не вдалося підготувати',
  refused: 'Пристрій відхилив оновлення',
  pay: 'Закінчилася підписка',
};
const PHOTO_TROUBLE = {
  blur: 'Друге фото розмите, його не прийнято. Тримайте телефон нерухомо й зніміть ще раз.',
  same: 'Друге фото майже таке саме, як перше, його не прийнято. Поверніть річ іншим боком.',
  empty: 'На другому фото не видно речі, його не прийнято. Покладіть річ посередині стола й зніміть згори.',
};

function createProto(root, options = {}) {
  const events = { say() {}, press() {}, screen() {}, ...options };
  const fresh = () => ({
    phone: !!options.phone, voice: false, commands: false, keys: true, site: 1, trouble: options.trouble ?? 'none',
    signedIn: false, paired: false, update: 'done', consent: false, volume: 60, speed: 1,
    ready: { Ключі: true, Телефон: true, Чашка: true }, own: [], draft: null, photos: 0, tried: false,
  });
  let s = fresh(), now = 'start', trail = [], said = [], timers = [], moving = false;
  const later = (ms, act) => timers.push(setTimeout(act, options.fast ? 0 : ms));

  // ---- what the site knows about the device -------------------------------------------------------
  const pending = () => s.update === 'waiting';
  function status() {
    if (!s.paired) return ["Пристрій ще не під'єднано."];
    if (s.trouble === 'pay') return ['Підписка закінчилася.', 'Пристрій працює, але змінити нічого не можна.'];
    if (s.update === 'failed') return ['Оновлення не вдалося підготувати.', 'Пристрій працює, як раніше.'];
    if (s.update === 'refused') return ['Пристрій не зміг запустити оновлення.', 'Він працює, як раніше.'];
    if (s.trouble === 'offline') return ["Пристрій не відповідає.", "Востаннє він був на зв'язку вчора ввечері.", ...(pending() ? ['Зміни збережено на сайті, він отримає їх, коли ввімкнеться.'] : [])];
    if (pending()) return ['Зміни збережено на сайті.', 'Пристрій їх ще не отримав.'];
    if (s.trouble === 'two') return ['Перший пристрій підтвердив останні зміни.', 'Другий вимкнений, він отримає їх, коли ввімкнеться.'];
    return ["Пристрій на зв'язку.", 'Останні зміни він підтвердив сьогодні.'];
  }
  /** One thing that needs the person now. It stands above the menu and never moves the menu. */
  function nextStep() {
    if (!s.paired) return { t: "Під'єднати пристрій", go: 'pair' };
    if (s.trouble === 'pay') return { t: 'Оплатити підписку', go: 'pay' };
    if (['failed', 'refused'].includes(s.update)) return { t: 'Оновити пристрій ще раз', act() { s.trouble = 'none'; changed(); home(); } };
    if (s.draft) return { t: 'Продовжити додавати річ', go: s.consent ? 'photo' : 'consent' };
    if (s.trouble === 'offline') return { t: 'Що робити, якщо пристрій мовчить', go: 'silent' };
    return null;
  }
  /** A change is saved on the site first; "done" is said only after the device has answered. */
  function changed(about = 'Пристрій підтвердив останні зміни.') {
    s.update = 'waiting';
    if (!s.paired || s.trouble === 'offline') return;
    later(6000, () => {
      if (!pending()) return;
      s.update = s.trouble === 'build' ? 'failed' : s.trouble === 'refused' ? 'refused' : 'done';
      news(s.update !== 'done' ? [...status(), 'Спробувати ще раз можна на головній сторінці.'] : s.trouble === 'two' ? status() : [about], true);
      refreshStatus();
    });
  }
  /** False when the change cannot be made; the person is told why. */
  function allowed() {
    if (s.trouble === 'pay') { open('pay'); return false; }
    return online();
  }
  function online() {
    if (s.trouble === 'net') { s.trouble = 'none'; news(['Немає інтернету.', 'Нічого не збережено.', 'Спробуйте ще раз за хвилину.']); return false; }
    return true;
  }
  const named = (name) => (Object.values(NAMES).includes(name) || name in s.ready ? name : 'Ваша річ');

  // ---- screens ------------------------------------------------------------------------------------
  const thing = (name, get, set) => ({
    t: name, on: get,
    act() {
      const active = [...Object.values(s.ready), ...s.own.map((o) => o.on)].filter(Boolean).length;
      if (get() && active === 1) { news(['Це остання річ, без неї пристрій мовчав би.', 'Спершу ввімкніть іншу.']); return; }
      if (!allowed()) return;
      set(!get()); turned(); changed();
      news([`${named(name)}: ${get() ? 'увімкнено' : 'вимкнено'}.`, ...status().slice(0, s.trouble === 'offline' ? 3 : 2), 'Щоб повернути, натисніть ще раз.']);
    },
  });
  const louder = (key, by, t) => ({
    t,
    act() {
      const max = key === 'volume' ? 100 : 2, min = key === 'volume' ? 10 : 0;
      if (s[key] + by > max || s[key] + by < min) { news([level(key), 'Далі нікуди.']); return; }
      if (!allowed()) return;
      s[key] += by; changed();
      el('#text').textContent = levels();
      news([level(key), 'Збережено на сайті.']);
    },
  });
  const level = (key) => (key === 'volume' ? `Гучність: ${TENS[s.volume / 10]}.` : `Швидкість: ${SPEEDS[s.speed]}.`);
  const levels = () => `Гучність ${s.volume} зі 100, говорить ${SPEEDS[s.speed]}. Зберігати не треба.`;
  const flag = (key, t, after = () => []) => ({ t, on: () => s[key], act() { s[key] = !s[key]; turned(); news([`${t}: ${s[key] ? 'увімкнено' : 'вимкнено'}.`, ...after()]); } });

  const screens = {
    start: () => ({
      title: 'Вітаємо в SensePath', text: 'SensePath вчить ваш пристрій впізнавати потрібні речі: ключі, гаманець, телефон. Це макет, справжніх дій він не робить.',
      items: [
        { t: 'Почати з голосом сайту', act: () => begin(true) },
        { t: 'Почати без голосу', hint: 'у мене своя програма читання', act: () => begin(false) },
      ],
      focus: 'item', bare: true,
    }),
    email: () => ({
      step: 'Крок 1 з 2', title: 'Ваша електронна пошта',
      text: 'SensePath не є медичним виробом і не гарантує безпеки в дорозі. Надсилаючи пошту, ви підтверджуєте, що це розумієте.',
      field: { type: 'email', auto: 'email', check: (v) => /^\S+@\S+\.\S+$/.test(v) || 'Це не схоже на адресу пошти. Перевірте, чи є в ній знак равлика й крапка.' },
      items: [{ t: 'Надіслати лист', act: () => online() && open('words') }],
      say: ['Крок перший із двох.', s.phone ? 'Напишіть свою електронну пошту і натисніть на клавіатурі «Далі».' : 'Напишіть свою електронну пошту і натисніть Enter.', 'SensePath не є медичним виробом і не гарантує безпеки в дорозі.', 'Надсилаючи пошту, ви підтверджуєте, що це розумієте.'],
    }),
    words: () => ({
      step: 'Крок 2 з 2', title: 'Три слова з листа', text: 'Три слова є вже в темі листа, відкривати його не треба. Напишіть їх або вставте.',
      note: 'Це макет: листа немає, напишіть будь-які три слова.',
      field: { type: 'text', auto: 'one-time-code', check: (v) => v.trim().split(/[\s,]+/).length === 3 || 'Потрібні рівно три слова. Вони є в темі листа.' },
      items: [{ t: 'Увійти', act() { s.signedIn = true; trail = []; open('home'); } }, { t: 'Надіслати лист ще раз', act: () => news(['Новий лист надіслано.', 'Це макет: листа немає, напишіть будь-які три слова.']) }],
      say: ['Крок другий із двох.', 'Три слова є в темі листа, відкривати його не треба.', s.phone ? 'Напишіть їх і натисніть на клавіатурі «Далі».' : 'Напишіть їх тут і натисніть Enter.', 'Це макет: листа немає, напишіть будь-які три слова.'],
    }),
    home: () => {
      const next = nextStep(), menu = MENU.map((x, i) => ({ ...x, key: i + 1 }));
      return { title: 'Головна', status: true, items: [...(next ? [{ ...next, next: true }] : []), ...menu], root: true,
        focus: next ? 'item' : 'title', how: [s.phone ? 'Щоб вибрати, проведіть праворуч.' : s.keys ? 'Натисніть цифру або стрілку вниз.' : 'Щоб вибрати, натисніть стрілку вниз.'],
        say: [...status(), ...(next ? [s.phone ? `${next.t}: торкніться двічі.` : `${next.t}: Enter.`] : []), ...menuSaid(), ...(s.phone ? ['Щоб вибрати, проведіть праворуч.'] : s.keys ? [] : ['Щоб вибрати, натисніть стрілку вниз.'])] };
    },
    things: () => ({
      title: 'Мої речі', text: 'Пристрій називає лише ввімкнені речі. Натисніть на річ, щоб вимкнути її або ввімкнути.',
      items: [
        ...Object.keys(s.ready).map((name) => thing(name, () => s.ready[name], (on) => { s.ready[name] = on; })),
        ...s.own.map((o) => thing(o.name, () => o.on, (on) => { o.on = on; })),
        ...(s.own.length ? [{ t: 'Видалити свою річ', go: 'remove' }] : []),
      ],
focus: 'title', how: howToSwitch(),
      say: ['Мої речі.', ...[...Object.entries(s.ready), ...s.own.map((o) => [o.name, o.on])].map(([name, on]) => `${named(name)}: ${on ? 'увімкнено' : 'вимкнено'}.`), ...(s.own.length ? ['Видалити свою річ.'] : []), ...howToSwitch()],
    }),
    remove: () => ({
      title: `Видалити назавжди: ${s.own.at(-1)?.name}?`, text: 'Фото зникнуть із сайту. Повернути їх не можна.',
      items: [{ t: 'Не видаляти', act: () => back() }, { t: 'Видалити', act() { if (!online()) return; home(); s.own.pop(); changed(); news(['Річ видалено.'], true); } }],
      say: ['Видалити річ назавжди?', 'Фото зникнуть із сайту.', 'Повернути їх не можна.', ...choice(['Не видаляти', 'Видалити'])],
    }),
    kind: () => ({
      step: 'Крок 1 з 3', title: 'Яку річ додати?',
      items: [...Object.keys(NAMES).map((t) => ({ t, act() { s.draft = { kind: t, name: NAMES[t] }; open(s.trouble === 'unknown' ? 'unknown' : 'name'); } })), { t: 'Інша річ', go: 'other' }],
      say: ['Крок перший із трьох.', 'Яку річ додати?', ...choice([...Object.keys(NAMES), 'Інша річ'])],
    }),
    other: () => ({
      step: 'Крок 1 з 3', title: 'Що це за річ?', field: { type: 'text', check: (v) => v.trim() !== '' || 'Напишіть, що це за річ.' },
      items: [{ t: 'Далі', act(v) { s.draft = { kind: v, name: v }; open('unknown'); } }],
      say: ['Що це за річ?', s.phone ? 'Напишіть і натисніть на клавіатурі «Далі».' : 'Напишіть і натисніть Enter.'],
    }),
    unknown: () => ({
      title: 'Пристрій ще не знає таких речей', text: 'Фото можна зберегти, але називати цю річ пристрій поки не буде. Він почне, коли вийде новіша модель.',
      items: [{ t: 'Вибрати іншу річ', act: () => back() }, { t: 'Усе одно зберегти', go: 'name' }],
      say: ['Пристрій ще не знає таких речей.', 'Фото можна зберегти, але називати цю річ пристрій поки не буде.', ...choice(['Вибрати іншу річ', 'Усе одно зберегти'])],
    }),
    name: () => ({
      step: 'Крок 2 з 3', title: 'Як її називати?', text: 'Так пристрій казатиме вголос. Можна залишити готову назву.',
      field: { type: 'text', value: s.draft.name, check: (v) => v.trim() !== '' || 'Напишіть назву речі.' },
      items: [{ t: 'Далі', act(v) { s.draft.name = v.trim(); s.photos = 0; s.tried = false; open(s.consent ? 'photo' : 'consent'); } }],
      say: ['Крок другий із трьох.', 'Як її називати?', `Зараз: ${named(s.draft.name).toLowerCase()}.`, s.phone ? 'Залишити: на клавіатурі «Далі».' : 'Залишити: Enter.', 'Або напишіть свою назву.'],
    }),
    consent: () => ({
      title: 'Дозвіл на фото', text: 'Фото бачите ви, помічники з розмітки та адміністратор. Сайт прибирає з фото місце зйомки, розмиває обличчя й видаляє оригінал. Питаємо один раз.',
      items: [{ t: 'Дозволяю', act() { if (allowed()) { s.consent = true; open('photo'); } } }, { t: 'Не дозволяю', act() { s.draft = null; home(); news(['Без дозволу річ не додано.'], true); } }],
      say: ['Дозвіл на фото.', 'Фото бачите ви, помічники з розмітки та адміністратор.', 'Сайт прибирає з фото місце зйомки, розмиває обличчя й видаляє оригінал.', 'Питаємо один раз.', ...choice(['Дозволяю', 'Не дозволяю'])],
    }),
    photo: () => {
      const one = s.phone || s.photos > 0, t = s.phone ? 'Зробити фото' : one ? 'Обрати ще одне фото' : 'Обрати три фото';
      const ask = s.photos === 0 ? 'Покладіть річ на стіл. Потрібні три фото з різних боків.' : s.photos === 1 ? 'Поверніть річ іншим боком.' : 'Переверніть річ і зніміть востаннє.';
      return {
        step: 'Крок 3 з 3', title: s.photos === 0 ? 'Три фото речі' : `Прийнято фото: ${s.photos} з 3`, text: ask, note: 'Це макет: камера не вмикається, фото з\'являться самі.',
        items: [{ t, act: takePhoto }],
        say: [...(s.photos === 0 ? ['Крок третій із трьох.', 'Покладіть річ на стіл.', 'Потрібні три фото з різних боків.', "Це макет: камера не вмикається, фото з'являться самі."] : [s.photos === 1 ? 'Поверніть річ іншим боком.' : 'Переверніть річ і зніміть востаннє.']), s.phone ? `${t}: торкніться двічі.` : `${t}: Enter.`],
      };
    },
    saved: () => ({
      title: 'Річ збережено на сайті', text: savedText(), items: [{ t: 'На головну', act: () => home() }, { t: 'Додати ще одну річ', go: 'kind' }], root: true,
      say: ['Усі три фото прийнято.', 'Річ збережено на сайті.', ...savedSaid(), ...choice(['На головну', 'Додати ще одну річ'])],
    }),
    sound: () => ({
      title: 'Голос і керування', text: levels(),
      items: [louder('volume', 10, 'Гучніше'), louder('volume', -10, 'Тихіше'), louder('speed', 1, 'Швидше'), louder('speed', -1, 'Повільніше'), { t: 'Кнопки пристрою', go: 'buttons' }],
      say: [level('volume'), level('speed'), ...choice(['Гучніше', 'Тихіше', 'Швидше', 'Повільніше', 'Кнопки пристрою'])],
    }),
    buttons: () => ({
      title: 'Кнопки пристрою', text: 'Тут можна змінити, що робить кожен рух джойстика. У макеті цього екрана немає.', items: [{ t: 'Назад до голосу', act: () => back() }],
      say: ['Кнопки пристрою.', 'У макеті цього екрана немає.', ...choice(['Назад до голосу'])],
    }),
    device: () => ({
      title: 'Мій пристрій', status: true, facts: s.paired,
      items: s.paired
        ? [{ t: "Перевірити зв'язок", act: () => news(status()) }, { t: "Під'єднати ще один пристрій", go: 'pair' }, { t: "Від'єднати пристрій", go: 'unpair' }]
        : [{ t: "Під'єднати пристрій", go: 'pair' }],
      say: [...status(), ...choice(s.paired ? ["Перевірити зв'язок", "Під'єднати ще один пристрій", "Від'єднати пристрій"] : ["Під'єднати пристрій"])],
    }),
    unpair: () => ({
      title: "Від'єднати пристрій?", text: 'Він більше не отримуватиме змін із сайту. Під\'єднати його можна буде знову.',
      items: [{ t: "Не від'єднувати", act: () => back() }, { t: "Від'єднати", act() { if (!online()) return; s.paired = false; s.update = 'done'; home(); news(["Пристрій від'єднано."], true); } }],
      say: ["Від'єднати пристрій?", 'Він більше не отримуватиме змін із сайту.', ...choice(["Не від'єднувати", "Від'єднати"])],
    }),
    silent: () => ({
      title: 'Якщо пристрій мовчить', text: 'Увімкніть пристрій, поставте його заряджатися й перевірте, чи є вдома інтернет. Усі зміни чекають на сайті, нічого не загубиться.',
      items: [{ t: "Перевірити зв'язок", act() { s.trouble = 'none'; if (pending()) changed(); home(); } }, { t: 'Написати в підтримку', go: 'help' }],
      say: ['Увімкніть пристрій, поставте його заряджатися й перевірте, чи є вдома інтернет.', 'Усі зміни чекають на сайті, нічого не загубиться.', ...choice(["Перевірити зв'язок", 'Написати в підтримку'])],
    }),
    pair: () => ({
      title: "Під'єднати пристрій", text: 'Увімкніть пристрій і скажіть йому код 4 7 2 9 1 5. Код діє десять хвилин. Сайт сам скаже, коли пристрій відповість.',
      note: 'Це макет: пристрій відповість сам за кілька секунд.', code: '472 915',
      items: [{ t: 'Повторити код', act: () => news(["Код: чотири, сім, два, дев'ять, один, п'ять."], false, 'Код: 4 7 2 9 1 5.') }],
      say: ['Увімкніть пристрій і скажіть йому код.', "Код: чотири, сім, два, дев'ять, один, п'ять.", 'Код діє десять хвилин.', 'Сайт сам скаже, коли пристрій відповість.', 'Це макет: пристрій відповість сам за кілька секунд.'],
    }),
    expired: () => ({
      title: 'Пристрій не відповів', text: 'Код більше не діє. Перевірте, чи пристрій увімкнений і чи є в нього інтернет.',
      items: [{ t: 'Отримати новий код', act() { s.trouble = 'none'; open('pair', { replace: true }); } }, { t: 'Написати в підтримку', go: 'help' }],
      say: ['Пристрій не відповів.', 'Код більше не діє.', 'Перевірте, чи пристрій увімкнений і чи є в нього інтернет.', ...choice(['Отримати новий код', 'Написати в підтримку'])],
    }),
    paired: () => ({
      title: "Пристрій під'єднано", text: 'Тепер він завантажує набір речей. Сайт скаже, коли пристрій підтвердить, що готовий.', items: [{ t: 'На головну', act: () => home() }, { t: 'Додати річ', go: 'kind' }], root: true,
      say: ["Пристрій під'єднано.", 'Тепер він завантажує набір речей.', 'Сайт скаже, коли пристрій підтвердить, що готовий.', ...choice(['На головну', 'Додати річ'])],
    }),
    help: () => ({
      title: 'Що сталося?', text: 'Відповість людина. Відповідь чекатиме на головній сторінці й прийде на пошту.',
      field: { type: 'text', check: (v) => v.trim() !== '' || 'Напишіть, що сталося.' },
      items: [{ t: 'Надіслати', act: () => online() && open('sent') }, { t: 'Команди сайту', go: 'commands' }],
      say: [s.phone ? 'Напишіть, що сталося, і натисніть на клавіатурі «Далі».' : 'Напишіть, що сталося, і натисніть Enter.', 'Відповість людина.'],
    }),
    sent: () => ({
      title: 'Повідомлення надіслано', text: 'Відповідь чекатиме на головній сторінці й прийде на пошту. Це макет, насправді нічого не надіслано.', items: [{ t: 'На головну', act: () => home() }], root: true,
      say: ['Повідомлення надіслано.', 'Відповідь чекатиме на головній сторінці й прийде на пошту.', 'Це макет, насправді нічого не надіслано.', ...choice(['На головну'])],
    }),
    commands: () => ({
      title: 'Команди сайту', text: s.phone ? 'Провести праворуч: далі. Провести ліворуч: назад у списку. Торкнутися двічі: вибрати. Двома пальцями: замовкнути.' : 'Цифри від 1 до 5 відкривають пункти головного меню з будь-якої сторінки. Стрілки вгору і вниз: вибір. Enter: виконати. Escape: назад. 0: на головну. 9: повторити. Control: замовкнути. Плюс і мінус: швидкість голосу сайту. Знак питання: ці команди.',
      items: [flag('keys', 'Швидкі клавіші')], say: [...commandsSaid(), ...choice([`Швидкі клавіші`])],
    }),
    profile: () => ({
      title: 'Профіль', text: s.trouble === 'pay' ? 'Підписка закінчилася.' : 'Підписка діє до 24 січня.',
      items: [
        { t: 'Голос сайту', on: () => s.voice, act: toggleVoice },
        flag('commands', 'Голосове керування', () => { frame(); return s.commands ? ['Тепер на кожній сторінці є кнопка «Сказати команду».', ...(s.phone ? [] : ['На клавіатурі це Alt і V.'])] : []; }),
        { t: 'Швидкість голосу сайту', act() { s.site = s.site >= 1.5 ? 1 : s.site + 0.25; news([`Голос сайту: ${{ 1: 'звичайно', 1.25: 'швидше', 1.5: 'дуже швидко' }[s.site]}.`]); } },
        { t: 'Вийти', act() { const { phone, trouble } = s; s = { ...fresh(), phone, trouble }; trail = []; open('start'); } },
      ],
      say: [s.trouble === 'pay' ? 'Підписка закінчилася.' : 'Підписка діє до двадцять четвертого січня.', ...choice(['Голос сайту', 'Голосове керування', 'Швидкість голосу сайту', 'Вийти'])],
    }),
    speak: () => ({
      title: 'Скажіть команду', text: 'Наприклад: зроби голос гучнішим, додай мої ключі, що впізнає пристрій, на головну.', note: 'Це макет: мікрофон не вмикається, напишіть команду.',
      field: { type: 'text', check: (v) => v.trim() !== '' || 'Напишіть команду.' }, items: [{ t: 'Готово', act: (v) => { back(true); command(v); } }],
      say: ['Скажіть команду.', 'Це макет: мікрофон не вмикається, напишіть команду.'],
    }),
    pay: () => ({
      title: 'Підписка закінчилася', text: 'Пристрій працює з тим, що на ньому вже є. Щоб щось змінити, треба оплатити підписку.',
      items: [{ t: 'Оплатити підписку', act: () => news(['Це макет, оплати тут немає.']) }, { t: 'Не зараз', act: () => home() }],
      say: ['Підписка закінчилася.', 'Пристрій працює з тим, що на ньому вже є.', 'Щоб щось змінити, треба оплатити підписку.', ...choice(['Оплатити підписку', 'Не зараз'])],
    }),
  };

  function savedSaid() {
    if (s.saved) return ['Називати її пристрій поки не буде.'];
    if (!s.paired) return ["Пристрій дізнається про неї, коли ви його під'єднаєте."];
    if (s.trouble === 'offline') return ['Пристрій не відповідає.', 'Він отримає її, коли ввімкнеться.'];
    return ['Пристрій її ще не знає.', 'Сайт скаже, коли він підтвердить.'];
  }
  const savedText = () => savedSaid().join(' ');
  function takePhoto() {
    if (!allowed()) return;
    const count = ['', 'Перше фото прийнято.', 'Друге фото прийнято.'];
    const bad = PHOTO_TROUBLE[s.trouble];
    if (bad && !s.tried && (!s.phone || s.photos === 1)) {
      s.tried = true;
      if (!s.phone) { s.photos = 2; open('photo', { replace: true, before: [bad, 'Інші два фото прийнято.'] }); } else news([bad]);
      return;
    }
    s.photos = s.phone ? s.photos + 1 : 3;
    if (s.photos < 3) { open('photo', { replace: true, before: [count[s.photos], s.photos === 1 ? 'Залишилося два.' : 'Залишилося одне.'] }); return; }
    const silent = s.trouble === 'unknown' || !(s.draft.kind in NAMES);
    s.own.push({ name: s.draft.name, on: !silent });
    s.saved = silent; const own = s.draft.name; s.draft = null;
    if (!silent) changed(own && 'Пристрій підтвердив: тепер він знає вашу річ.');
    trail = [];
    open('saved', { replace: true });
  }

  // ---- speech -------------------------------------------------------------------------------------
  /** Names first, then how to choose: the keys are the same on every page. */
  const choice = (names) => (s.phone ? names.map((t, i) => (i ? `${t}.` : `${t}: торкніться двічі.`)) : names.map((t, i) => (i ? `${t}.` : `${t}: Enter.`))).concat(names.length > 1 ? [s.phone ? 'Інші: проведіть праворуч.' : 'Інші: стрілка вниз.'] : []);
  /** On a page where nothing is chosen yet, Enter does not press the first thing by surprise. */
  const howToSwitch = () => (s.phone ? ['Вибрати річ: проведіть праворуч.', 'Подвійний дотик вимикає її або вмикає.'] : ['Вибрати річ: стрілка вниз.', 'Enter вимикає її або вмикає.']);
  const menuSaid = () => (s.keys && !s.phone ? MENU.map((x, i) => `${x.t}: ${NUMBERS[i]}.`) : MENU.map((x) => `${x.t}.`));
  const commandsSaid = () => (s.phone
    ? ['Провести праворуч: далі.', 'Провести ліворуч: назад у списку.', 'Торкнутися двічі: вибрати.', 'Двома пальцями: замовкнути.', 'Профіль, оплата і голосове керування: праворуч після всіх пунктів.']
    : ['Цифри від одного до п\'яти відкривають головне меню.', 'Стрілки вгору і вниз: вибір.', 'Enter: виконати.', 'Escape: назад.', 'Нуль: на головну.', "Дев'ять: повторити.", 'Control: замовкнути.', 'Плюс і мінус: швидкість голосу сайту.', 'Знак питання: ці команди.', 'Профіль, оплата і голосове керування: стрілкою вниз після всіх пунктів.']);
  function say(texts, after = false) {
    if (!s.voice) return;
    said = after ? [...said, ...texts] : texts;
    events.say(texts, { after, speed: s.site });
  }
  const hush = () => events.say([], { speed: s.site });
  /** Something has happened on the same page. It is shown, read by a screen reader and said aloud. */
  function news(texts, after = false, written = texts.join(' ')) {
    const e = el('#news');
    e.textContent = '';
    setTimeout(() => { e.textContent = written; }, 60);
    say(texts, after);
  }

  // ---- drawing ------------------------------------------------------------------------------------
  const view = () => screens[now]();
  const el = (selector) => root.querySelector(selector);
  /** The page first, then the way around, then the profile and the voice: arrows and swipes reach everything. */
  const actions = () => ['main button', 'nav button:not([hidden])', '.profile:not([hidden])', '.voice'].flatMap((x) => [...root.querySelectorAll(x)]);
  const tone = () => (!s.paired ? 'none' : ['failed', 'refused'].includes(s.update) || ['offline', 'pay'].includes(s.trouble) ? 'bad' : pending() ? 'wait' : 'good');
  const mark = '<svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><path d="M5 27C5 17 27 21 27 11" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 7"/><circle cx="27" cy="6" r="4" fill="var(--mark)"/></svg>';
  /** The camera on its strap; its light shows what the words beside it say. */
  const picture = () => `<svg class="picture" viewBox="0 0 220 120" aria-hidden="true"><path d="M0 34C46 4 70 44 76 58M220 34c-46-30-70 10-76 24" fill="none" stroke="var(--strap)" stroke-width="12"/><rect x="58" y="36" width="104" height="56" rx="18" fill="var(--body)"/><rect x="58" y="70" width="104" height="22" rx="11" fill="#0003"/><circle cx="92" cy="62" r="15" fill="#0b1524"/><circle cx="92" cy="62" r="8" fill="#2f6fd6"/><circle cx="88" cy="58" r="3" fill="#fff"/><circle cx="138" cy="62" r="7" fill="var(--light)"/></svg>`;

  /** The frame stays between the pages, so a screen reader says only what is new. */
  function frame() {
    if (!el('form')) {
      root.innerHTML = `
        <header><button type="button" class="voice">Голос сайту</button><button type="button" class="logo">${mark}<span>SensePath</span></button><button type="button" class="profile">Профіль</button></header>
        <main><form novalidate role="presentation"></form></main>
        <p id="news" role="status"></p>
        <nav aria-label="Навігація"><button type="button" data-nav="back">Назад</button><button type="button" data-nav="again">Повторити</button><button type="button" data-nav="speak">Сказати команду</button><button type="button" data-nav="home">На головну</button></nav>`;
    }
    const v = view();
    el('.voice').setAttribute('aria-pressed', s.voice);
    el('.profile').hidden = !s.signedIn;
    el('.logo').setAttribute('aria-label', s.signedIn ? 'SensePath, головна сторінка' : 'SensePath');
    el('.logo').disabled = !s.signedIn;
    el('nav').hidden = !!v.bare;
    el('[data-nav=back]').hidden = now === 'home' || trail.length === 0;
    el('[data-nav=home]').hidden = !s.signedIn || now === 'home';
    el('[data-nav=again]').hidden = !s.voice;
    el('[data-nav=speak]').hidden = !s.commands || !s.signedIn || now === 'speak';
  }
  const text = (value) => { const e = document.createElement('i'); e.textContent = value; return e.innerHTML; };
  function render(before) {
    const v = view();
    frame();
    const item = (x, i) => `<button type="${v.field && i === 0 ? 'submit' : 'button'}" data-i="${i}"${x.on ? ` role="switch" aria-checked="${x.on()}"` : ''}${x.next ? ' class="next"' : ''}>${x.key && s.keys && !s.phone ? `<kbd aria-hidden="true">${x.key}</kbd>` : ''}<span>${text(x.t)}${x.hint ? `<small>${x.hint}</small>` : ''}</span>${x.on ? `<b aria-hidden="true">${x.on() ? 'увімкнено' : 'вимкнено'}</b>` : ''}</button>`;
    const items = v.items.map(item), next = v.items[0].next ? items.shift() : '';
    el('form').className = `${now}${v.status ? ' has-status' : ''}`;
    el('form').innerHTML = `
      <div class="about">
        ${v.step ? `<p class="step" id="step">${v.step}</p>` : ''}
        <h1 tabindex="-1" id="title" aria-describedby="step text note">${v.field ? `<label for="field">${v.title}</label>` : text(v.title)}</h1>
        ${v.status ? `<div class="status ${tone()}">${picture()}<p id="text">${status().join(' ')}</p></div>${v.facts ? `<dl>${facts().map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>` : ''}` : v.text ? `<p id="text">${text([...(before ?? []), v.text].join(' '))}</p>` : ''}
        ${v.code ? `<p class="code" aria-hidden="true">${v.code}</p>` : ''}${next}
      </div>
      <div class="do">
        ${v.field ? `<input id="field" type="${v.field.type}" autocomplete="${v.field.auto ?? 'off'}" enterkeyhint="next" aria-describedby="${v.step ? 'step ' : ''}text note error"><p id="error" role="alert"></p>` : ''}
        ${items.length > 2 ? `<ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul>` : items.join('')}
        ${v.note ? `<p class="note" id="note">${v.note}</p>` : ''}
      </div>`;
    if (v.field?.value) el('#field').value = v.field.value;
    el('#news').textContent = '';
    if (options.document) document.title = `${v.step ? v.step + '. ' : ''}${v.title} | SensePath, макет`;
    events.screen(now, { ...s });
  }
  function refreshStatus() {
    if (['saved', 'paired'].includes(now)) el('#text').textContent = status().join(' ');
    if (!el('.status')) return;
    if (el('dl')) el('dl').innerHTML = facts().map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
    el('.status').className = `status ${tone()}`; el('#text').textContent = status().join(' ');
    // A new next step is drawn at the next visit: nothing may move under the finger of the person.
  }
  /** A switch changes in place: replaced by a new element, a screen reader would lose it. */
  function turned() {
    view().items.forEach((x, i) => { if (!x.on) return; const b = el(`[data-i="${i}"]`); b.setAttribute('aria-checked', x.on()); b.querySelector('b').textContent = x.on() ? 'увімкнено' : 'вимкнено'; });
    frame();
  }
  function place() {
    const v = view(), quietly = { preventScroll: !options.document };
    moving = true;
    root.scrollTop = 0;
    if (options.document) scrollTo(0, 0);
    if (v.field) { el('#field').focus(quietly); if (v.field.value) el('#field').select(); }
    else if (s.voice ? v.focus !== 'title' : now === 'start') el('[data-i="0"]').focus(quietly);
    else el('#title').focus(quietly);
    moving = false;
  }

  const facts = () => [
    ["Останній зв'язок", s.trouble === 'offline' ? 'вчора, 21:40' : 'сьогодні, 14:32'],
    ['Набір речей', `${[...Object.values(s.ready), ...s.own.map((o) => o.on)].filter(Boolean).length}, ${s.update === 'done' ? 'пристрій підтвердив' : 'останніх змін ще немає'}`],
    ['Гучність', `${s.volume} зі 100`],
  ];

  // ---- moving -------------------------------------------------------------------------------------
  function open(name, { back: returning = false, replace = false, before } = {}) {
    if (!returning && !replace && now !== name && now !== 'start' && now !== 'speak') {
      if (now === 'words' || view().root) trail = now === 'words' ? [] : ['home'];
      else trail.push(now);
      if (options.history) try { history.pushState({ n: trail.length }, ''); pushed++; } catch { /* a frame without history */ }
    }
    if (name === 'home') trail = [];
    now = name;
    render(before); place();
    say([...(before ?? []), ...(view().say ?? [`${view().title}.`, view().text, ...choice(view().items.map((x) => (x.on ? `${named(x.t)}, ${x.on() ? 'увімкнено' : 'вимкнено'}` : x.t)))])]);
    if (name === 'pair') later(options.pairAfter ?? 20000, answered);
  }
  function answered() {
    if (now !== 'pair') return;
    if (s.trouble === 'code' || s.trouble === 'offline') { open('expired', { replace: true }); return; }
    s.paired = true; changed(); open('paired', { replace: true });
  }
  function back(quiet = false) { if (now === 'start' || (now === 'home' && !quiet)) { hush(); return; } open(trail.pop() ?? (s.signedIn ? 'home' : 'email'), { back: true }); }
  function home() { if (s.signedIn) open('home', { back: true }); }

  function begin(voice) {
    s.voice = voice; now = 'email'; render(); place();
    if (voice) say(['Вітаємо в SensePath!', 'Це макет, справжніх дій він не робить.', s.phone ? 'Сайт говоритиме з вами. Замовкне він від дотику двома пальцями.' : 'Сайт говоритиме з вами. Замовкне він від клавіші Control.', ...view().say]);
  }
  function toggleVoice() {
    s.voice = !s.voice; turned();
    if (s.voice) say(['Сайт говоритиме з вами.', ...(view().say ?? [])]); else { hush(); news(['Голос сайту вимкнено.']); }
  }
  function press(i) {
    const v = view(), x = v.items[i];
    if (v.field && i === 0) {
      const value = el('#field').value, result = v.field.check(value);
      if (result !== true) { el('#error').textContent = result; el('#field').setAttribute('aria-invalid', 'true'); el('#field').setAttribute('aria-describedby', 'error'); el('#field').focus(); say([result]); return; }
      x.act(value); return;
    }
    if (x.act) x.act(); else go(x.go);
  }
  /** Pages that begin a change say at once when it cannot be made, not after five steps. */
  const go = (name) => { if (name === 'kind' ? allowed() : name === 'pair' ? online() : true) open(name); };
  /** What a person can ask for in their own words, when they have turned voice control on. */
  function command(words) {
    const w = words.toLowerCase(), has = (...list) => list.some((x) => w.includes(x));
    const run = (name, i) => { open(name); view().items[i].act(); };
    if (has('гучніш', 'голосніш')) run('sound', 0);
    else if (has('тихіш')) run('sound', 1);
    else if (has('що') && has('впізна', 'розпізна')) open('things');
    else if (has('вимкни', 'прибери') && has('ключ', 'телефон', 'чашк')) { open('things'); const i = has('ключ') ? 0 : has('телефон') ? 1 : 2; if (view().items[i].on()) view().items[i].act(); }
    else if (has('дода')) { const kind = Object.keys(NAMES).find((k) => w.includes(k.toLowerCase().slice(0, 4))); if (!allowed()) return; if (kind) { s.draft = { kind, name: NAMES[kind] }; s.photos = 0; s.tried = false; open(s.trouble === 'unknown' ? 'unknown' : s.consent ? 'photo' : 'consent'); } else open('kind'); }
    else if (has("під'єдна", 'підʼєдна', 'підключ')) go('pair');
    else if (has('підтримк', 'допомог')) open('help');
    else if (has('назад')) back();
    else if (has('головн')) home();
    else news(['Не розумію цієї команди.', 'Нічого не змінено.']);
  }

  // ---- keys, clicks, touch ------------------------------------------------------------------------
  function step(by) {
    const list = actions(), at = list.indexOf(document.activeElement);
    list[Math.max(0, Math.min(list.length - 1, at + by))].focus();
  }
  const nav = { back: () => back(), again: () => say(said), speak: () => open('speak'), home };
  function key(event) {
    const k = event.key;
    if (event.altKey && event.code === 'KeyV' && s.commands && s.signedIn) { event.preventDefault(); events.press('Alt+V'); open('speak'); return; }
    if (['Shift', 'Alt', 'Meta', 'CapsLock'].includes(k) || event.altKey || event.metaKey) return;
    if (k === 'Control') { hush(); return; }
    if (event.ctrlKey) return;
    const field = event.target.id === 'field';
    if (!(field && (k.length === 1 || k === 'Backspace'))) events.press(k);
    if (now === 'start') {
      if (k === 'Tab') return;
      const quiet = k === 'Escape' || ((k === 'Enter' || k === ' ') && event.target.dataset?.i === '1');
      event.preventDefault(); begin(!quiet); return;
    }
    if (k === 'Escape') { event.preventDefault(); goBack(); return; }
    const act = (what) => { event.preventDefault(); what(); };
    if (s.signedIn && s.keys && !field && /^[0-5]$/.test(k)) { act(() => (k === '0' ? home() : go(MENU[k - 1].go))); return; }
    if (!s.voice) return; // the browser and the screen reader do the rest
    if (k === 'Enter' && event.target.id === 'title') act(() => say(view().how ?? said));
    else if (k === 'ArrowDown') act(() => step(1));
    else if (k === 'ArrowUp') act(() => (event.target.dataset?.i === '0' || (el('#field') && actions().indexOf(event.target) === 0) ? (el('#field') ?? event.target).focus() : step(-1)));
    else if (field || !s.keys) return;
    else if (k === '9') act(nav.again);
    else if (k === '?') act(() => say(commandsSaid()));
    else if (k === '+' || k === '-') act(() => { s.site = Math.max(1, Math.min(2, s.site + (k === '+' ? 0.25 : -0.25))); say(said); });
  }
  /** Through the history of the browser, so that both ways back agree; a frame that ignores it still goes back. */
  let pushed = 0, leaving = null;
  function goBack() {
    if (!pushed || !trail.length || now === 'home') { back(); return; }
    leaving = setTimeout(() => { leaving = null; back(); }, 300);
    history.back();
  }
  root.addEventListener('keydown', key);
  root.addEventListener('submit', (e) => { e.preventDefault(); press(0); });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.matches('.voice')) { if (now === 'start') begin(true); else toggleVoice(); }
    else if (b.matches('.profile')) open('profile');
    else if (b.matches('.logo')) home();
    else if (b.dataset.nav) (b.dataset.nav === 'back' ? goBack : nav[b.dataset.nav])();
    else if (b.type === 'button') press(+b.dataset.i);
  });
  /** Whatever gets the focus is named, whichever key brought it there: Enter does what was heard last. */
  root.addEventListener('focusin', (e) => {
    if (moving || !s.voice) return;
    const b = e.target.closest('button');
    if (e.target.id === 'field') { say(view().say.slice(0, 2)); return; }
    if (!b) return;
    const i = b.dataset.i, x = i === undefined ? null : view().items[i];
    say([x?.on ? `${named(x.t)}: ${x.on() ? 'увімкнено' : 'вимкнено'}.` : x?.key && s.keys && !s.phone ? `${x.t}: ${NUMBERS[x.key - 1]}.` : b.matches('.voice') ? 'Голос сайту: увімкнено.' : b.matches('.logo') ? 'На головну.' : `${x?.t ?? b.textContent}.`]);
  });
  if (options.history) addEventListener('popstate', () => { clearTimeout(leaving); leaving = null; pushed = Math.max(0, pushed - 1); if (now !== 'start') back(true); });

  // Only for a phone without a screen reader. With TalkBack or VoiceOver the page is an ordinary one.
  const gesture = {
    next: () => step(1), previous: () => step(-1), any: () => now === 'start' && begin(true),
    double: () => { if (now === 'start') { begin(true); return; } const e = document.activeElement; if (e.id === 'field') press(0); else if (e.id === 'title') say(view().how ?? said); else e.click(); },
  };
  if (options.touch) {
    let from, last = 0;
    root.addEventListener('touchstart', (e) => { from = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: performance.now(), n: e.touches.length }; }, { passive: true });
    root.addEventListener('touchend', (e) => {
      const at = performance.now();
      if (!from || at - from.at < 20) return; // a screen reader presses by itself
      if (now === 'start') { if (!e.target.closest('[data-i="1"]')) { e.preventDefault(); events.press('дотик'); begin(true); } return; }
      if (!s.voice || e.target.closest('input')) return;
      e.preventDefault();
      if (from.n > 1) { hush(); return; }
      const dx = e.changedTouches[0].clientX - from.x;
      if (Math.abs(dx) > 50) { events.press('помах'); gesture[dx > 0 ? 'next' : 'previous'](); }
      else if (at - last < 400) { last = 0; events.press('подвійний дотик'); gesture.double(); }
      else { last = at; const b = e.target.closest('button'); if (b) b.focus(); }
    });
  }

  function reset(state = {}, screen = 'start') {
    timers.forEach(clearTimeout); timers = []; trail = []; said = [];
    s = { ...fresh(), ...state };
    open(screen, { back: true });
  }
  render();
  if (options.autofocus !== false) place();
  return { reset, answered, gesture, key, command, back, screen: () => now, state: () => s, names: Object.keys(screens), listen(heard) { const say = events.say; events.say = (texts, how) => { heard(texts); say(texts, how); }; }, items: () => view().items.map((x) => x.t), focusStart: place, trouble(t) { s.trouble = t; if (now === 'home' || now === 'device') open(now, { back: true }); } };
}
Object.assign(globalThis, { createProto, TROUBLES });
