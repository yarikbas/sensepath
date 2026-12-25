// The mock-up itself: pages as data, one renderer. Nothing is sent anywhere.
const UNITS = ['нуль', 'один', 'два', 'три', 'чотири', "п'ять", 'шість', 'сім', 'вісім', "дев'ять", 'десять', 'одинадцять', 'дванадцять', 'тринадцять'];
const OF = ['нуля', 'одного', 'двох', 'трьох', 'чотирьох', "п'яти", 'шести', 'семи', 'восьми', "дев'яти", 'десяти', 'одинадцяти', 'дванадцяти', 'тринадцяти'];
const ORDER = ['', 'перший', 'другий', 'третій', 'четвертий', "п'ятий", 'шостий'];
const TENS = ['нуль', 'десять', 'двадцять', 'тридцять', 'сорок', "п'ятдесят", 'шістдесят', 'сімдесят', 'вісімдесят', "дев'яносто", 'сто'];
const SPEEDS = ['повільно', 'звичайно', 'швидко'];
const LEVELS = ['докладно', 'звичайно', 'стисло'];
const cap = (t) => t[0].toUpperCase() + t.slice(1);
/** A sentence that is written with digits and said with words. */
const both = (written, ...said) => ({ written, said });
const written = (list = []) => list.map((x) => x.written ?? x).filter(Boolean);
const aloud = (list = []) => list.flatMap((x) => x.said ?? [x]);

/** The first setup. Any step can be left; the next visit goes on from there. */
const SETUP = ['email', 'pair', 'choose', 'tune', 'check', 'first'];
const READY = { 'Дрібні речі': ['Ключі', 'Гаманець', 'Телефон', 'Окуляри', 'Навушники'], Кухня: ['Чашка', 'Тарілка', 'Пляшка'], Кімната: ['Пульт', 'Сумка', 'Двері', 'Стілець', 'Стіл'] };
const KINDS = {
  Ключі: { name: 'Мої ключі', ask: 'Як називати ці ключі?', like: 'Наприклад, «Мої ключі», «Мамині ключі» або «Ключі від автомобіля».', find: 'За цією назвою ви зможете попросити пристрій знайти їх.', learn: 'ваші ключі' },
  Гаманець: { name: 'Мій гаманець', ask: 'Як називати цей гаманець?', like: 'Наприклад, «Мій гаманець» або «Гаманець для карток».', find: 'За цією назвою ви зможете попросити пристрій знайти його.', learn: 'ваш гаманець' },
  Телефон: { name: 'Мій телефон', ask: 'Як називати цей телефон?', like: 'Наприклад, «Мій телефон» або «Робочий телефон».', find: 'За цією назвою ви зможете попросити пристрій знайти його.', learn: 'ваш телефон' },
  Окуляри: { name: 'Мої окуляри', ask: 'Як називати ці окуляри?', like: 'Наприклад, «Мої окуляри» або «Темні окуляри».', find: 'За цією назвою ви зможете попросити пристрій знайти їх.', learn: 'ваші окуляри' },
};
const OTHER = { ask: 'Як називати цю річ?', like: 'Наприклад, «Моя парасолька».', find: 'За цією назвою ви зможете попросити пристрій знайти її.', learn: 'вашу річ' };
const MOVES = { 'Короткі рухи': ['Угору', 'Униз', 'Ліворуч', 'Праворуч', 'Натиснути'], Утримування: ['Утримати вгору', 'Утримати вниз', 'Утримати ліворуч', 'Утримати праворуч', 'Утримати натиснутим'], 'Двічі й довго': ['Натиснути двічі', 'Довго утримати'] };
const ACTIONS = { 'Режими і список': ['Попередній режим', 'Наступний режим', 'Назад у списку', 'Далі у списку', 'Виконати'], Голос: ['Голосніше', 'Тихіше', 'Замовкнути', 'Повторити'], Пристрій: ['Голосова команда', 'Стан пристрою', 'Вимкнути'] };
const JOYSTICK = Object.fromEntries(Object.values(MOVES).flat().map((move, i) => [move, ['Попередній режим', 'Наступний режим', 'Назад у списку', 'Далі у списку', 'Виконати', 'Голосніше', 'Тихіше', 'Замовкнути', 'Повторити', 'Голосова команда', 'Стан пристрою', 'Вимкнути'][i]]));
const MODELS = [
  { t: 'Домашній набір SensePath', a: 'Тринадцять домашніх предметів: ключі, чашка, телефон та інші.' },
  { t: 'Кухня', a: "Ложка, ніж, каструля та ще дев'ять предметів. На перевірці знайшла вісім предметів з одинадцяти." },
  { t: 'Майстерня', a: 'Викрутка, молоток, рулетка та ще чотири предмети. На перевірці знайшла сім предметів із десяти.' },
];
/** What can go wrong. Chosen on a page of the mock-up that is not in any menu: Alt+E. */
const TROUBLES = {
  none: 'Усе гаразд', offline: 'Пристрій вимкнений', two: 'Пристроїв два, другий вимкнений', net: 'Зник інтернет', code: 'Пристрій не відповів на код', blur: 'Одне фото розмите',
  same: 'Два фото однакові', empty: 'На фото не видно речі', unknown: 'Модель не знає такої речі', build: 'Оновлення не вдалося підготувати', refused: 'Пристрій відхилив оновлення', pay: 'Закінчилася підписка',
};
const PHOTO_TROUBLE = {
  blur: 'Друге фото розмите, його не прийнято. Тримайте телефон нерухомо й зніміть ще раз.',
  same: 'Друге фото майже таке саме, як перше, його не прийнято. Поверніть річ іншим боком.',
  empty: 'На другому фото не видно речі, його не прийнято. Покладіть річ посередині стола й зніміть згори.',
};
/** Pages that anyone may read. All the others belong to an account. */
const OPEN = ['start', 'welcome', 'abilities', 'email', 'words', 'home', 'learn', 'lesson', 'help', 'faq', 'fix', 'answer', 'how', 'lab'];

function createProto(root, options = {}) {
  const events = { say() {}, press() {}, screen() {}, ...options };
  const fresh = () => ({
    phone: !!options.phone, voice: false, commands: false, keys: true, site: 1, level: 0, trouble: options.trouble ?? 'none',
    signedIn: false, paired: false, setup: 0, walk: false, after: null, update: 'done', about: null, consent: false,
    volume: 60, speed: 1, dev: { language: 0, doubt: 0, side: 0, unsure: 0 }, joy: { ...JOYSTICK }, move: 'Угору', model: 0, wanted: 1,
    modes: { 'Пошук речей': true, 'Що навколо': true, 'Читання тексту': true, Купюри: true },
    ready: Object.fromEntries(Object.values(READY).flat().map((x) => [x, true])), own: [], gone: null, extra: null, draft: null, photos: 0, goal: 3, tried: false, silent: false,
    lesson: 'find', part: 0, answer: ['faq', 0],
  });
  let s = fresh(), now = 'start', trail = [], said = [], timers = [], moving = false, typed = {}, aside = null;
  const later = (ms, act) => timers.push(setTimeout(act, options.fast ? 0 : ms));

  // ---- what the site knows about the device -------------------------------------------------------
  const pending = () => ['waiting', 'later'].includes(s.update);
  function status() {
    if (!s.signedIn) return ['Ви ще не увійшли.', 'Навчання й допомогу можна відкрити без входу.'];
    if (!s.paired) return ['Пристрій ще не підключено.'];
    if (s.trouble === 'pay') return ['Підписка закінчилася.', 'Пристрій працює, але змінити нічого не можна.'];
    if (s.update === 'failed') return ['Оновлення не вдалося підготувати.', 'Пристрій працює, як раніше.'];
    if (s.update === 'refused') return ['Пристрій не зміг запустити оновлення.', 'Він працює, як раніше.'];
    if (s.trouble === 'offline') return ['Пристрій не відповідає.', "Востаннє він був на зв'язку вчора ввечері.", ...(pending() ? ['Зміни збережено на сайті, він отримає їх, коли ввімкнеться.'] : [])];
    if (s.update === 'later') return ['Ваш пристрій підключено.', 'Нову річ на нього ще не встановлено.'];
    if (s.update === 'waiting') return ['Зміни збережено на сайті.', 'Пристрій їх ще не отримав.'];
    if (s.trouble === 'two') return ['Перший пристрій встановив усі зміни.', 'Другий вимкнений, він отримає їх, коли ввімкнеться.'];
    return ['Ваш пристрій підключено.', 'Усі останні зміни встановлено.'];
  }
  /** One thing that waits for the person. It stands above the sections and never moves them. */
  function nextStep() {
    if (s.setup) return { t: 'Продовжити налаштування', act: goOn, about: `Перше налаштування не закінчено. Залишилося кроків: ${UNITS[7 - s.setup]}.` };
    if (!s.signedIn) return { t: 'Увійти або зареєструватися', go: 'email', about: 'Потрібна лише електронна пошта, без пароля.' };
    if (!s.paired) return { t: 'Підключити пристрій', go: 'pair', about: ABOUT.pair };
    if (s.trouble === 'pay') return { t: 'Оплатити підписку', go: 'pay', about: ABOUT.pay };
    if (['failed', 'refused'].includes(s.update)) return { t: 'Оновити пристрій ще раз', go: 'update', about: ABOUT.update };
    if (s.draft) return { t: 'Продовжити додавати річ', go: s.consent ? 'photo' : 'consent', about: 'Залишилися фото.' };
    if (s.trouble === 'offline') return { t: 'Що робити, якщо пристрій мовчить', act() { s.answer = ['fix', 0]; open('answer'); }, about: ANSWERS.fix[0].a[0] };
    if (s.update === 'later') return { t: 'Встановити нову річ на пристрій', go: 'update', about: ABOUT.update };
    return null;
  }
  /** A change is saved on the site first; "done" is said only after the device has answered. */
  function changed(about) {
    s.update = 'waiting'; s.about = about ?? s.about;
    if (!s.paired || s.trouble === 'offline') return;
    later(6000, () => {
      if (s.update !== 'waiting') return;
      s.update = s.trouble === 'build' ? 'failed' : s.trouble === 'refused' ? 'refused' : 'done';
      const good = s.about ?? 'Пристрій підтвердив останні зміни.'; s.about = null;
      news(s.update !== 'done' ? [...status(), 'Спробувати ще раз можна на головній сторінці.'] : s.trouble === 'two' ? status() : [good, ...(now === 'check' ? ['Можна перевіряти.'] : [])], { after: true });
      refresh();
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
  const RECORDED = new Set([...Object.values(READY).flat(), ...Object.values(KINDS).map((k) => k.name), 'Пошук речей', 'Що навколо', 'Читання тексту', 'Купюри', 'Голос сайту', 'Голосове керування', 'Швидкі клавіші']);
  /** Names that a person has typed have no recording. */
  const named = (name) => (RECORDED.has(name) ? name : 'Ваша річ');

  // ---- kinds of items -----------------------------------------------------------------------------
  const to = (t, go, more = {}) => ({ t, go, about: ABOUT[go], ...more });
  const thing = (name, get, set) => ({
    t: name, on: get,
    act() {
      const active = [...Object.values(s.ready), ...s.own.map((o) => o.on)].filter(Boolean).length;
      if (get() && active === 1) { news(['Це остання річ, без неї пристрій мовчав би.', 'Спершу ввімкніть іншу.']); return; }
      if (!allowed()) return;
      set(!get()); turned(); refresh(); changed();
      news([`${named(name)}: ${get() ? 'увімкнено' : 'вимкнено'}.`, ...(s.walk ? [] : status().slice(0, s.trouble === 'offline' ? 3 : 2)), 'Щоб повернути, натисніть ще раз.']);
    },
  });
  const louder = (key, by, t) => ({
    t,
    act() {
      const max = key === 'volume' ? 100 : 2, min = key === 'volume' ? 20 : 0;
      if (s[key] + by > max || s[key] + by < min) { news(aloudLevel(key).concat('Далі нікуди.')); return; }
      if (!allowed()) return;
      s[key] += by; changed(); refresh();
      news([...aloudLevel(key), 'Збережено на сайті.']);
    },
  });
  const aloudLevel = (key) => (key === 'volume' ? [`Гучність: ${TENS[s.volume / 10]}.`] : [`Швидкість: ${SPEEDS[s.speed]}.`]);
  const levels = () => [both(`Гучність: ${s.volume} зі 100.`, ...aloudLevel('volume')), aloudLevel('speed')[0]];
  const tuning = () => [louder('volume', 10, 'Гучніше'), louder('volume', -10, 'Тихіше'), louder('speed', 1, 'Швидше'), louder('speed', -1, 'Повільніше')];
  const flag = (box, key, t, after = () => [], about) => ({ t, about, on: () => box()[key], act() { box()[key] = !box()[key]; turned(); news([`${t}: ${box()[key] ? 'увімкнено' : 'вимкнено'}.`, ...after()]); } });
  /** A setting with a few values: each press takes the next one. */
  const cycle = (t, get, values, set, about) => ({ t: `${t}: ${values[get()]}`, about, act() { if (set((get() + 1) % values.length) === false) return; relabel(); } });
  const ofDevice = (t, key, values, about) => cycle(t, () => s.dev[key], values, (v) => { if (!allowed()) return false; s.dev[key] = v; changed(); news([`${t}: ${values[v]}.`, 'Збережено на сайті.']); }, about);
  const leaveIt = (t, act) => ({ t, act });

  // ---- the first setup ----------------------------------------------------------------------------
  const step = (extra) => (s.walk ? [s.setup, 6, extra] : undefined);
  /** To the step that comes after this one; a check of the device needs a device. */
  function onward(before) {
    s.setup += 1;
    while ((s.setup === 1 && s.signedIn) || (s.setup === 2 && s.paired) || (s.setup === 5 && !s.paired)) s.setup += 1;
    trail = [];
    if (s.setup > SETUP.length) { s.setup = 0; s.walk = false; open('level', { before }); } else open(SETUP[s.setup - 1], { before });
  }
  function goOn() { s.walk = true; s.setup = Math.max(1, s.setup) - 1; onward(); }

  // ---- pages --------------------------------------------------------------------------------------
  // why: what it is for (detailed only); tell: always; what: what to do (not at the brief level);
  // then: what happens next (detailed only). `task`: what to do is said always. `menu`: equal choices, so nothing is preselected.
  const pages = {
    start: () => ({
      title: 'SensePath', tell: ['Пристрій, який знаходить речі, читає й розповідає, що навколо.'],
      items: [{ t: 'Почати з голосом сайту', act: () => begin(true) }, { t: 'Почати без голосу', hint: 'у мене своя програма читання', act: () => begin(false) }],
      bare: true, note: 'Це макет, справжніх дій він не робить.',
    }),
    welcome: () => ({
      title: 'Вітаємо в SensePath', root: true,
      tell: ['SensePath допомагає знаходити предмети, розпізнавати власні речі, читати текст і дізнаватися, що навколо вас.', 'На цьому сайті ви можете налаштувати пристрій і навчити його впізнавати ваші речі.'],
      what: ['Сайт може провести вас через перше налаштування.'],
      items: [
        { t: 'Налаштувати SensePath покроково', about: 'Шість коротких кроків. Будь-який можна відкласти.', act: goOn },
        to('Дізнатися більше про можливості', 'abilities'),
        { t: 'Перейти до головного меню', about: 'Для тих, хто вже знає сайт.', act() { s.level = 1; home(); } },
      ],
    }),
    abilities: () => ({
      title: 'Що вміє SensePath',
      tell: ['Знаходить предмети й веде до них. Досить сказати пристрою: знайди ключі.', 'Здебільшого відрізняє ваші речі від чужих, якщо ви додали їхні фото.', 'Читає текст українською та англійською.', 'Називає купюри й розповідає, що навколо.', 'Він не попереджає про перешкоди й не замінює тростину.'],
      items: [{ t: 'Налаштувати SensePath покроково', act: goOn }, { t: 'Перейти до головного меню', act() { s.level = 1; home(); } }],
    }),
    email: () => ({
      step: s.walk ? step() : [1, 2], title: 'Ваша електронна пошта',
      why: ['Акаунт зберігає ваші речі й налаштування. Якщо акаунта ще немає, він створиться сам.'],
      tell: ['SensePath не є медичним виробом і не гарантує безпеки в дорозі.', 'Надсилаючи пошту, ви підтверджуєте, що це розумієте.'],
      then: ['На пошту прийде лист із трьома словами.'],
      field: { type: 'email', auto: 'email', check: (v) => /^\S+@\S+\.\S+$/.test(v) || 'Це не схоже на адресу пошти. Перевірте, чи є в ній знак равлика й крапка.' },
      items: [{ t: 'Надіслати лист', act: () => online() && open('words') }],
    }),
    words: () => ({
      step: s.walk ? step('лист') : [2, 2], title: 'Три слова з листа',
      why: ['Так сайт перевіряє, що пошта ваша. Пароль вигадувати не треба.'], what: ['Слова є вже в темі листа, відкривати його не треба.'],
      then: s.walk ? ['Потім підключимо пристрій.'] : [], note: 'Це макет: листа немає, напишіть будь-які три слова.',
      field: { type: 'text', auto: 'one-time-code', check: (v) => v.trim().split(/[\s,]+/).length === 3 || 'Потрібні рівно три слова. Вони є в темі листа.' },
      items: [
        { t: 'Увійти', act() { s.signedIn = true; trail = []; typed = {}; if (s.walk) { onward(['Ви увійшли.']); return; } const { after } = s; s.after = null; if (after) go(after); else home(); } },
        { t: 'Надіслати лист ще раз', act: () => news(['Новий лист надіслано.']) },
      ],
    }),
    pair: () => (s.paired && s.walk
      ? { step: step(), title: 'Пристрій підключено', items: [{ t: 'Далі', act: () => onward() }] }
      : {
        step: step(), title: 'Підключення пристрою',
        why: ['Пристрій і сайт мають дізнатися одне про одного. Тоді зміни із сайту приходитимуть на пристрій самі.'],
        task: true, tell: ['Увімкніть пристрій. Коли він скаже «Готово», скажіть йому код.'], code: '472 915', codeSaid: ["Код: чотири, сім, два, дев'ять, один, п'ять."],
        then: ['Код діє десять хвилин. Коли пристрій відповість, сайт скаже про це.'], note: 'Це макет: пристрій відповість сам за кілька секунд.',
        items: [
          { t: 'Повторити код', act: () => news(["Код: чотири, сім, два, дев'ять, один, п'ять."], { as: 'Код: 4 7 2 9 1 5.' }) },
          { t: 'Пристрій не чує коду', act() { s.answer = ['fix', 0]; open('answer'); } },
          ...(s.walk ? [{ t: 'Підключити пізніше', about: 'Решту можна налаштувати й без пристрою.', act: () => onward() }] : []),
        ],
      }),
    expired: () => ({
      step: step(), title: 'Пристрій не відповів', tell: ['Код більше не діє.'], what: ['Перевірте, чи пристрій увімкнений і чи є в нього інтернет.'],
      items: [{ t: 'Отримати новий код', act() { s.trouble = 'none'; open('pair', { replace: true }); } }, { t: 'Написати в підтримку', go: 'support' }, ...(s.walk ? [{ t: 'Підключити пізніше', act: () => onward() }] : [])],
    }),
    paired: () => ({
      title: 'Пристрій підключено', root: true, tell: ['Тепер він завантажує набір предметів.', 'Сайт скаже, коли пристрій буде готовий.'],
      items: [{ t: 'На головну', act: () => home() }, to('Перевірити роботу пристрою', 'check')],
    }),
    choose: () => {
      const on = Object.values(s.ready).filter(Boolean).length;
      return {
        step: step(), title: 'Що розпізнаватиме пристрій',
        why: ['Читати текст, називати купюри й розповідати, що навколо, пристрій уміє без налаштування.'],
        tell: on === 13 ? ['Пристрій знаходить тринадцять домашніх предметів: ключі, гаманець, телефон, чашку та інші.'] : [chosen(on)], what: ['Можна залишити все або вибрати лише потрібне.'],
        then: ['Змінити вибір можна будь-коли в розділі «Конфігурація пристрою».'],
        items: [{ t: on === 13 ? 'Залишити всі' : 'Далі з моїм вибором', act: () => onward() }, to('Вибрати самостійно', 'current')],
      };
    },
    tune: () => ({
      step: step(), title: 'Голос пристрою', why: ['Пристрій відповідає голосом, тож має бути добре чутно.'], tell: levels(),
      then: ['Гучність можна змінювати й на самому пристрої: утримуйте джойстик угору або вниз.'],
      items: [{ t: 'Залишити так', act: () => onward() }, ...tuning()],
    }),
    check: () => ({
      step: step(), title: 'Перевірка пристрою', why: ['Переконаймося, що пристрій бачить і говорить.'],
      task: true, tell: [...(s.update === 'waiting' ? [s.trouble === 'offline' ? 'Пристрій не відповідає.' : 'Пристрій ще завантажує набір предметів. Сайт скаже, коли він буде готовий.'] : []), 'Покладіть перед собою чашку або телефон.', 'Утримуйте джойстик посередині й скажіть: що навколо.', 'Чи назвав пристрій предмет?'],
      then: ['Якщо ні, сайт підкаже, що перевірити.'],
      items: [{ t: 'Так, назвав', act: works }, { t: 'Ні, не назвав', go: 'checkAgain' }, { t: 'Перевірити пізніше', act: () => (s.walk ? onward() : home()) }],
    }),
    checkAgain: () => ({
      step: step(), title: 'Спробуймо ще раз', what: ['Увімкніть світло, станьте за крок від предмета й повільно поверніться до нього.', 'Потім знову скажіть: що навколо.'],
      items: [{ t: 'Тепер назвав', act: works }, { t: 'Пристрій мовчить', act() { s.answer = ['fix', 0]; open('answer'); } }, { t: 'Перевірити пізніше', act: () => (s.walk ? onward() : home()) }],
    }),
    first: () => ({
      step: step(), title: 'Навчання користуванню', why: ['Пристроєм керують джойстик і голос. Уроки короткі, їх завжди можна повторити.'],
      tell: ['Перший урок: як знайти предмет.'], then: ['Усі уроки є на головній сторінці, у розділі «Навчання користуванню».'],
      items: [{ t: 'Почати урок', act() { s.lesson = 'find'; s.part = 0; open('lesson'); } }, { t: 'Завершити налаштування', act: () => onward() }],
    }),
    level: () => ({
      title: s.paired ? 'Налаштування завершено' : 'Майже готово', root: true, explain: true, tell: [...(s.paired ? [] : ['Залишилося підключити пристрій. Нагадування буде на головній сторінці.']), 'Як докладно пояснювати далі?'],
      then: ['Змінити це можна в профілі, у пункті «Голос сайту».'],
      items: [['Звичайно', 1, 'Назви пунктів і їхні цифри.'], ['Докладно', 0, 'Ще й пояснення до кожного розділу.'], ['Стисло', 2, 'Лише перший пункт. Решту сайт називає, коли ви до неї дійдете.']].map(([t, level, about]) => ({ t, about, act() { s.level = level; home(); } })),
    }),

    home: () => ({
      title: 'Головна', status: true, menu: true, root: true, next: nextStep(),
      why: ['Основні розділи завжди стоять на своїх місцях. Швидкі дії потрібні для щоденних справ.'],
      blocks: [
        { title: 'Основні розділи', items: [to('Конфігурація пристрою', 'config'), to('Навчання користуванню', 'learn'), to('Допомога', 'help'), to('Профіль', 'profile')] },
        { title: 'Швидкі дії', quick: true, items: [to('Додати власну річ', 'kind'), to('Змінити гучність', 'volume'), to('Перевірити стан пристрою', 'state'), to('Оновити пристрій', 'update')] },
      ],
    }),
    config: () => ({
      title: 'Конфігурація пристрою', menu: true, why: ['Тут ви можете вибрати, які предмети розпізнаватиме ваш пристрій, змінити його голос, налаштувати джойстик або встановити оновлення.'],
      items: [to('Що розпізнає пристрій', 'recognise'), to('Голос і керування', 'control'), to('Мої пристрої', 'devices'), to('Оновлення пристрою', 'updates'), to('Моделі спільноти', 'community')],
    }),
    recognise: () => ({
      title: 'Що розпізнає пристрій', menu: true, why: ['Пристрій називає предмети з готового набору і ваші особисті речі.'],
      items: [to('Поточні предмети', 'current'), to('Мої особисті речі', 'own'), to('Додати предмет', 'kind'), to('Вибрати готовий набір', 'ready')],
    }),
    current: () => ({
      title: 'Поточні предмети', menu: true, why: ['Вимкнений предмет пристрій бачить, але не називає.'], tell: [chosen(Object.values(s.ready).filter(Boolean).length)],
      what: s.walk ? [s.phone ? 'Коли закінчите, натисніть «Назад».' : both('Коли закінчите, натисніть «Назад» або Escape.', 'Коли закінчите, натисніть Escape.')] : [],
      blocks: Object.entries(READY).map(([title, names]) => ({ title, items: names.map((name) => thing(name, () => s.ready[name], (on) => { s.ready[name] = on; })) })),
    }),
    own: () => ({
      title: 'Мої особисті речі', menu: true, why: ['Це речі, які пристрій упізнає за вашими фото.'], tell: s.own.length ? [] : ['Своїх речей ще немає.'],
      blocks: [
        { items: [to('Додати власну річ', 'kind'), { t: 'Додати фото до речі', about: 'Що більше фото, то рідше пристрій помиляється.', act: () => (s.own.length ? open('extra') : news(['Спершу додайте річ.'])) }, { t: 'Видалити річ', about: 'Назавжди, разом із фото.', act: () => (s.own.length ? open('remove') : news(['Видаляти ще нічого.'])) }] },
        ...(s.own.length ? [{ title: 'Ваші речі', items: s.own.map((o) => thing(o.name, () => o.on, (on) => { o.on = on; })) }] : []),
      ],
    }),
    extra: () => ({ title: 'До якої речі додати фото?', menu: true, items: s.own.map((o, i) => ({ t: o.name, own: true, act: () => morePhotos(i) })) }),
    remove: () => ({ title: 'Яку річ видалити?', menu: true, items: s.own.map((o, i) => ({ t: o.name, own: true, act() { s.gone = i; open('removeSure'); } })) }),
    removeSure: () => ({
      title: `Видалити назавжди: ${s.own[s.gone]?.name}?`, titleSaid: ['Видалити цю річ назавжди?'], tell: ['Фото зникнуть із сайту. Повернути їх не можна.'], careful: true,
      items: [leaveIt('Не видаляти', () => back()), leaveIt('Видалити', () => { if (!online()) return; s.own.splice(s.gone, 1); changed(); trail = ['home', 'config', 'recognise']; open('own', { back: true, before: ['Річ видалено.'] }); })],
    }),
    ready: () => ({
      title: 'Готовий набір', why: ['Готова модель SensePath знає тринадцять домашніх предметів. Фото для них не потрібні.'], tell: [chosen(Object.values(s.ready).filter(Boolean).length)],
      items: [
        { t: 'Увімкнути всі', act() { if (!allowed()) return; Object.keys(s.ready).forEach((k) => { s.ready[k] = true; }); changed(); refresh(); news(['Усі тринадцять предметів увімкнено.', 'Збережено на сайті.']); } },
        to('Вибрати з набору', 'current'),
      ],
    }),

    control: () => ({
      title: 'Голос і керування', menu: true, why: ['Тут змінюється те, як пристрій говорить і як він слухається рук.'],
      items: [to('Голос пристрою', 'deviceVoice'), to('Гучність і швидкість', 'volume'), to('Керування джойстиком', 'joystick'), to('Режими роботи', 'modes')],
    }),
    deviceVoice: () => ({
      title: 'Голос пристрою', menu: true, what: ['Кожне натискання вибирає наступне значення.'],
      items: [
        ofDevice('Мова', 'language', ['українська', 'англійська'], 'Якою мовою говорить пристрій.'),
        ofDevice('Непевність', 'doubt', ['словами', 'відсотками'], 'Словами: мабуть, ключі. Відсотками: ключі, сімдесят відсотків.'),
        ofDevice('Напрямок', 'side', ['ліворуч і праворуч', 'за годинником'], 'За годинником: ключі на другій годині.'),
        ofDevice('Сумнівні знахідки', 'unsure', ['мовчати', 'називати'], 'Якщо називати, підказок більше, але більше й помилок.'),
      ],
    }),
    volume: () => ({ title: 'Гучність і швидкість', tell: levels(), then: ['Зберігати не треба: зміна сама піде на пристрій.'], items: tuning() }),
    joystick: () => ({
      title: 'Керування джойстиком', menu: true, why: ['Тут перелічено всі рухи джойстика і те, що вони роблять.'], what: ['Натисніть на рух, щоб змінити його дію.'],
      blocks: [
        ...Object.entries(MOVES).map(([title, moves]) => ({ title, items: moves.map((move) => ({ t: `${move}: ${s.joy[move].toLowerCase()}`, says: [move, s.joy[move]], act() { s.move = move; open('action'); } })) })),
        { title: 'Усі рухи', items: [{ t: 'Повернути початкові', act() { if (!allowed()) return; s.joy = { ...JOYSTICK }; changed(); relabel(); news(['Усі рухи знову початкові.', 'Збережено на сайті.']); } }] },
      ],
    }),
    action: () => ({
      title: `${s.move}: що робити?`, titleSaid: [`${s.move}.`, 'Що має робити цей рух?'], menu: true, tell: [both(`Зараз: ${s.joy[s.move].toLowerCase()}.`, 'Зараз:', `${s.joy[s.move]}.`)],
      why: ['Рух, який робив це раніше, отримає теперішню дію, тож жодна не загубиться.'],
      blocks: Object.entries(ACTIONS).map(([title, list]) => ({ title, items: list.map((t) => ({ t, act() {
        if (!allowed()) return;
        const other = Object.keys(s.joy).find((m) => s.joy[m] === t), old = s.joy[s.move];
        s.joy[other] = old; s.joy[s.move] = t; changed();
        const move = s.move; back(true, [both(`${move}: ${t.toLowerCase()}. Збережено на сайті.`, `${move}.`, `${t}.`, 'Збережено на сайті.')]);
      } })) })),
    }),
    modes: () => ({
      title: 'Режими роботи', menu: true, why: ['Режими перемикає джойстик, угору й униз. Вимкнений режим він пропускає.'],
      items: [['Пошук речей', 'Пристрій веде до вибраної речі.'], ['Що навколо', 'Пристрій називає все, що бачить.'], ['Читання тексту', 'Лист, етикетка або оголошення.'], ['Купюри', 'Називає гривні й рахує їх. Справжність не перевіряє.']].map(([t, about]) => ({
        t, about, on: () => s.modes[t],
        act() {
          if (s.modes[t] && Object.values(s.modes).filter(Boolean).length === 1) { news(['Це останній режим, вимкнути його не можна.']); return; }
          if (!allowed()) return;
          s.modes[t] = !s.modes[t]; turned(); changed(); news([`${t}: ${s.modes[t] ? 'увімкнено' : 'вимкнено'}.`, 'Збережено на сайті.']);
        },
      })),
    }),

    devices: () => ({ title: 'Мої пристрої', menu: true, why: ['Підключений пристрій сам забирає зміни із сайту, коли має інтернет.'], items: [to('Стан пристрою', 'state'), to('Підключити пристрій', 'pair'), to("Від'єднати пристрій", 'unpair')] }),
    state: () => ({
      title: 'Стан пристрою', status: true, facts: s.paired,
      items: [s.paired ? { t: 'Перевірити ще раз', act: () => news(status()) } : to('Підключити пристрій', 'pair'), to('Перевірити роботу пристрою', 'check')],
    }),
    unpair: () => (s.paired
      ? { title: "Від'єднати пристрій?", tell: ['Він більше не отримуватиме змін із сайту. Підключити його можна буде знову.'], careful: true,
        items: [leaveIt("Не від'єднувати", () => back()), leaveIt("Від'єднати", () => { if (!online()) return; s.paired = false; s.update = 'done'; home(["Пристрій від'єднано."]); })] }
      : { title: "Від'єднати пристрій", tell: ['Жодного пристрою не підключено.'], items: [to('Підключити пристрій', 'pair')] }),
    updates: () => ({ title: 'Оновлення пристрою', menu: true, why: ['Налаштування йдуть на пристрій самі. Нову річ сайт готує довше, тому спершу питає вас.'], items: [to('Оновити пристрій', 'update'), to('Завантажити пакет', 'package'), to('Історія оновлень', 'history')] }),
    update: () => ({
      title: s.update === 'done' ? 'Усе вже встановлено' : s.trouble === 'offline' ? 'Оновлення чекає на пристрій' : s.update === 'waiting' ? 'Пристрій оновлюється' : 'Оновити не вдалося',
      tell: s.update === 'done' ? ['Пристрій підтвердив останні зміни.'] : s.update === 'waiting' && s.trouble !== 'offline' ? ['Сайт скаже, коли пристрій підтвердить. Чекати тут не треба.'] : status(),
      root: true, items: [{ t: 'На головну', act: () => home() }, to('Історія оновлень', 'history')],
    }),
    package: () => ({
      title: 'Завантажити пакет', why: ['Пакет потрібен, лише якщо пристрій зовсім без інтернету.'], what: ['Завантажте файл і скопіюйте його на пристрій кабелем або флешкою.'],
      items: [{ t: 'Завантажити файл', act: () => news(['Це макет, файла тут немає.']) }],
    }),
    history: () => ({
      title: 'Історія оновлень', list: [...(s.update === 'done' ? [] : ['Щойно. Ще чекає на пристрій.']), both('Сьогодні, 14:32. Змінено гучність. Встановлено.', 'Сьогодні. Змінено гучність. Встановлено.'), both('Учора, 21:10. Готовий набір предметів. Встановлено.', 'Учора. Готовий набір предметів. Встановлено.')],
    }),
    community: () => ({
      title: 'Моделі спільноти', menu: true, why: ['Модель визначає, які види предметів знає пристрій. На ньому працює одна модель.'], tell: [`Зараз: ${MODELS[s.model].t}.`],
      items: MODELS.map((m, i) => ({ t: m.t, about: m.a, act() { s.wanted = i; open('model'); } })),
    }),
    model: () => ({
      title: MODELS[s.wanted].t, tell: [MODELS[s.wanted].a, ...(s.wanted === s.model ? ['Ця модель уже на пристрої.'] : [])], why: ['У житті помилок буває більше, ніж на перевірці.'],
      items: s.wanted === s.model ? [leaveIt('Назад до моделей', () => back())]
        : [{ t: 'Встановити замість теперішньої', about: 'Попередню модель можна повернути будь-коли.', act() { if (!allowed()) return; s.model = s.wanted; go('update', true); } }, leaveIt('Не змінювати', () => back())],
    }),

    kind: () => ({
      step: [1, 4], title: 'Яку річ додати?', menu: true, why: ['Ви можете навчити пристрій відрізняти ваші речі від інших схожих предметів. Здебільшого він їх відрізняє, але інколи помиляється.'],
      items: [...Object.keys(KINDS).map((t) => ({ t, act() { s.draft = { kind: t, name: KINDS[t].name }; s.photos = 0; s.goal = 3; s.extra = null; open(s.trouble === 'unknown' ? 'unknown' : 'name'); } })), { t: 'Інша річ', go: 'other' }],
    }),
    other: () => ({
      step: [1, 4], title: 'Що це за річ?', what: ['Одним словом, наприклад: парасолька.'], field: { type: 'text', check: (v) => v.trim() !== '' || 'Напишіть, що це за річ.' },
      items: [{ t: 'Далі', act(v) { s.draft = { kind: v, name: v }; s.photos = 0; s.goal = 3; s.extra = null; open('unknown'); } }],
    }),
    unknown: () => ({
      title: 'Пристрій ще не знає таких речей', tell: ['Фото можна зберегти, але називати цю річ пристрій поки не буде.'],
      items: [{ t: 'Вибрати іншу річ', act: () => back() }, { t: 'Усе одно зберегти', go: 'name' }],
    }),
    name: () => {
      const k = KINDS[s.draft.kind] ?? OTHER;
      return {
        step: [2, 4], title: k.ask, why: [k.like, k.find], what: [both('Можна залишити готову назву.', `Зараз: ${named(s.draft.name).toLowerCase()}.`, 'Можна залишити або написати свою.')],
        field: { type: 'text', value: s.draft.name, check: (v) => v.trim() !== '' || 'Напишіть назву речі.' },
        items: [{ t: 'Далі', act(v) { s.draft.name = v.trim(); s.photos = 0; s.tried = false; open(s.consent ? 'photo' : 'consent'); } }],
      };
    },
    consent: () => ({
      step: [3, 4, 'дозвіл'], title: 'Дозвіл на фото', why: ['Фото потрібні, щоб пристрій навчився впізнавати вашу річ.'],
      tell: ['Фото бачите ви, помічники з розмітки та адміністратор.', 'Сайт прибирає з фото місце зйомки, розмиває обличчя й видаляє оригінал.', 'Питаємо один раз.'],
      items: [{ t: 'Дозволяю', act() { if (allowed()) { s.consent = true; open('photo'); } } }, { t: 'Не дозволяю', act() { s.draft = null; home(['Без дозволу річ не додано.']); } }],
    }),
    photo: () => {
      const done = s.photos - (s.goal - 3), k = KINDS[s.draft.kind] ?? OTHER;
      const t = s.phone ? 'Зробити фото' : done ? 'Обрати ще одне фото' : 'Обрати три фото';
      return {
        step: [3, 4], title: done === 0 ? 'Три фото речі' : `Прийнято фото: ${done} із 3`, titleSaid: done === 0 ? undefined : [],
        why: done === 0 ? [`Щоб пристрій навчився впізнавати ${k.learn}, потрібно щонайменше три фото з різних боків.`, 'Сайт допоможе зробити їх по черзі.'] : [],
        task: true, tell: [done === 0 ? 'Покладіть річ на стіл, де більше нічого немає.' : done === 1 ? 'Поверніть річ іншим боком.' : 'Переверніть річ і зніміть востаннє.'],
        note: "Це макет: камера не вмикається, фото з'являться самі.", items: [{ t, act: takePhoto }],
      };
    },
    saved: () => (s.silent
      ? { step: [4, 4], title: 'Фотографії збережено', root: true, tell: ['Називати цю річ пристрій поки не буде. Він почне, коли вийде новіша модель.'], items: [{ t: 'На головну', act: () => home() }, to('Додати ще одну річ', 'kind')] }
      : {
        step: [4, 4], title: 'Фотографії збережено', root: true,
        tell: [s.goal === 6 ? 'Тепер цю річ пристрій знатиме з шести фото.' : both(`Ви додали предмет «${s.own.at(-1)?.name}».`, `Ви додали предмет: ${named(s.own.at(-1)?.name).toLowerCase()}.`), s.goal === 6 ? 'Щоб він їх отримав, потрібно встановити оновлення.' : 'Щоб пристрій почав його розпізнавати, потрібно встановити оновлення.'],
        then: ['Якщо додаєте кілька речей, оновіть пристрій один раз наприкінці.'],
        items: [
          { t: 'Оновити пристрій зараз', act: () => go('update') }, to('Додати ще одну річ', 'kind'), { t: 'Зробити це пізніше', act: () => home() },
          ...(s.goal === 3 ? [{ t: 'Додати ще три фото', about: 'Із шістьма фото пристрій помиляється рідше.', act: () => morePhotos(s.extra ?? s.own.length - 1) }] : []),
        ],
      }),

    learn: () => ({
      title: 'Навчання користуванню', menu: true, why: ['Кожен урок має три короткі частини. Пройти його можна з пристроєм у руках.'],
      items: [{ t: 'Перше налаштування', about: 'Пройти всі кроки налаштування ще раз.', act: goOn }, ...['find', 'teach', 'read', 'steer'].map((id) => ({ t: LESSONS[id].title, about: LESSONS[id].about, act() { s.lesson = id; s.part = 0; open('lesson'); } }))],
    }),
    lesson: () => {
      const { title, parts } = LESSONS[s.lesson], last = s.part === parts.length - 1, order = Object.keys(LESSONS), following = order[order.indexOf(s.lesson) + 1];
      const next = following && { t: 'Наступний урок', about: `${LESSONS[following].title}.`, act() { s.lesson = following; s.part = 0; open('lesson', { replace: true }); } };
      return {
        step: [s.part + 1, parts.length, null, 'Частина'], title, titleSaid: s.part ? [] : undefined, tell: parts[s.part],
        items: !last ? [{ t: 'Далі', act() { s.part += 1; open('lesson', { replace: true }); } }]
          : [...(s.walk ? [{ t: 'Завершити налаштування', act: () => onward() }] : s.lesson === 'teach' ? [to('Додати власну річ зараз', 'kind')] : []), ...(next ? [next] : []), ...(s.walk ? [] : [{ t: 'До всіх уроків', act() { trail = ['home']; open('learn', { back: true }); } }])],
      };
    },

    help: () => ({ title: 'Допомога', menu: true, items: [to('Поширені запитання', 'faq'), to('Усунення несправностей', 'fix'), to('Звернення до підтримки', 'support')] }),
    faq: () => ({ title: 'Поширені запитання', menu: true, items: ANSWERS.faq.map(({ t }, i) => ({ t, act() { s.answer = ['faq', i]; open('answer'); } })) }),
    fix: () => ({ title: 'Усунення несправностей', menu: true, items: ANSWERS.fix.map(({ t }, i) => ({ t, act() { s.answer = ['fix', i]; open('answer'); } })) }),
    answer: () => {
      const { t, a, next } = ANSWERS[s.answer[0]][s.answer[1]];
      return { title: t, tell: a, items: [next ? to(next.t, next.go) : { t: 'До всіх запитань', act: () => { trail = ['home', 'help']; open('faq', { back: true }); } }, to('Написати в підтримку', 'support')] };
    },
    support: () => ({
      title: 'Що сталося?', why: ['Відповість людина. Відповідь чекатиме на головній сторінці й прийде на пошту.'],
      field: { type: 'text', check: (v) => v.trim() !== '' || 'Напишіть, що сталося.' },
      items: [{ t: 'Надіслати', act: () => online() && open('sent') }, to('Мої звернення', 'tickets')],
    }),
    tickets: () => ({ title: 'Мої звернення', tell: ['Звернень ще немає.'] }),
    sent: () => ({ title: 'Повідомлення надіслано', root: true, tell: ['Відповідь чекатиме на головній сторінці й прийде на пошту.'], note: 'Це макет, насправді нічого не надіслано.', items: [{ t: 'На головну', act: () => home() }] }),

    profile: () => ({ title: 'Профіль', menu: true, items: [to('Підписка', 'pay'), to('Голос сайту', 'siteVoice'), to('Режим сайту', 'siteMode'), to('Видалення акаунта', 'erase'), to('Вихід', 'leave')] }),
    pay: () => ({
      title: s.trouble === 'pay' ? 'Підписка закінчилася' : 'Підписка', tell: s.trouble === 'pay' ? ['Пристрій працює з тим, що на ньому вже є.', 'Щоб щось змінити, треба оплатити підписку.'] : [both('Підписка діє до 24 січня.', 'Підписка діє до двадцять четвертого січня.')],
      items: [{ t: 'Оплатити місяць', act: () => news(['Це макет, оплати тут немає.']) }, { t: 'Не зараз', act: () => home() }],
    }),
    siteVoice: () => ({
      title: 'Голос сайту', menu: true, why: ['Це голос самого сайту. Голос пристрою змінюється в розділі «Конфігурація пристрою».'],
      items: [
        { t: 'Голос сайту', on: () => s.voice, act: toggleVoice, about: 'Вимкніть, якщо маєте свою програму читання з екрана.' },
        cycle('Пояснення', () => s.level, LEVELS, (v) => { s.level = v; news([`Пояснення: ${LEVELS[v]}.`]); }, 'Докладно, звичайно або стисло. Більше завжди розкаже кнопка «Детальніше».'),
        cycle('Швидкість', () => Math.round((s.site - 1) * 4), ['звичайна', 'швидша', 'дуже швидка'], (v) => { s.site = 1 + v / 4; news([`Швидкість: ${['звичайна', 'швидша', 'дуже швидка'][v]}.`]); }, 'Як швидко говорить сайт.'),
        flag(() => s, 'commands', 'Голосове керування', () => { frame(); return s.commands ? ['Тепер на кожній сторінці є кнопка «Сказати команду».', ...(s.phone ? [] : ['На клавіатурі це Alt і V.'])] : []; }, 'Можна сказати, що зробити, наприклад: зроби голос гучнішим.'),
        flag(() => s, 'keys', 'Швидкі клавіші', () => [], 'Цифри для вибору, нуль для головної сторінки.'),
      ],
    }),
    siteMode: () => ({
      title: 'Режим сайту', why: ['Більшості людей потрібен лише звичайний режим.'], tell: ['Зараз: звичайний режим.'],
      items: [{ t: 'Залишити звичайний', act: () => back() }, { t: 'Режим зрячого помічника', about: 'Розмітка фото й навчання моделей. Потрібен зір.', act: () => news(['У макеті режиму помічника немає.']) }],
    }),
    erase: () => ({
      title: 'Видалити акаунт назавжди?', tell: ['Зникнуть усі ваші фото, речі, налаштування й підписка. Повернути їх не можна.'], careful: true,
      items: [leaveIt('Не видаляти', () => back()), leaveIt('Видалити акаунт', () => open('eraseWords'))],
    }),
    eraseWords: () => ({
      title: 'Три слова з листа', what: ['Щоб підтвердити видалення, напишіть три слова з листа.'], note: 'Це макет: листа немає, напишіть будь-які три слова.',
      field: { type: 'text', check: (v) => v.trim().split(/[\s,]+/).length === 3 || 'Потрібні рівно три слова. Вони є в темі листа.' }, items: [{ t: 'Видалити назавжди', act: () => signOut() }],
    }),
    leave: () => ({ title: 'Вийти з акаунта?', tell: ['Ваші речі й налаштування залишаться.'], careful: true, items: [leaveIt('Залишитися', () => back()), leaveIt('Вийти', () => signOut())] }),

    how: () => ({
      title: 'Як керувати',
      list: !s.voice ? ['Це звичайна сторінка: один заголовок і кнопки. Ваша програма читання працює, як завжди.', ...(s.phone ? [] : ['Цифри вибирають пункти, коли програма в режимі форм.'])]
        : s.phone ? ['Провести праворуч: наступний пункт.', 'Провести ліворуч: попередній пункт.', 'Торкнутися двічі: вибрати.', 'Провести вниз: наступна група пунктів.', 'Провести вгору: детальніше.', 'Двома пальцями: замовкнути.']
          : ['Цифра: вибрати пункт із цим номером.', 'Стрілки вгору і вниз: рухатися пунктами.', 'Enter: вибрати.', 'Page Down: наступна група пунктів.', 'Стрілка праворуч: детальніше.', 'Escape: назад.', 'Нуль: на головну.', "Дев'ять: повторити.", 'Control: замовкнути.', 'Плюс і мінус: швидкість голосу сайту.', 'Знак питання: почути це ще раз.'],
    }),
    speak: () => ({
      title: 'Скажіть команду', what: ['Наприклад: зроби голос гучнішим, додай мої ключі, на головну.'], note: 'Це макет: мікрофон не вмикається, напишіть команду.',
      field: { type: 'text', check: (v) => v.trim() !== '' || 'Напишіть команду.' }, items: [{ t: 'Готово', act: (v) => { back(true); command(v); } }],
    }),
    lab: () => ({
      title: 'Що має піти не так?', menu: true, tell: [`Зараз: ${TROUBLES[s.trouble].toLowerCase()}.`],
      items: Object.entries(TROUBLES).map(([k, t]) => ({ t, act() { s.trouble = k; if (k === 'none' && s.update !== 'done') s.update = 'done'; back(true); } })),
    }),
  };
  function chosen(on) { return both(`Увімкнено ${on} із 13.`, `Увімкнено ${UNITS[on]} із тринадцяти.`); }
  function works() { if (s.walk) onward(['Чудово, пристрій працює.']); else home(['Чудово, пристрій працює.']); }
  function morePhotos(i) { if (!allowed()) return; s.extra = i; s.draft = { kind: s.own[i].kind, name: s.own[i].name }; s.photos = 3; s.goal = 6; s.tried = false; open(s.consent ? 'photo' : 'consent'); }
  function signOut() { const { phone, trouble } = s; s = { ...fresh(), phone, trouble }; trail = []; typed = {}; open('start', { back: true }); }
  function takePhoto() {
    if (!allowed()) return;
    const base = s.goal - 3, done = s.photos - base, bad = PHOTO_TROUBLE[s.trouble];
    if (bad && !s.tried && (!s.phone || done === 1)) {
      s.tried = true;
      if (!s.phone) { s.photos = base + 2; open('photo', { replace: true, before: [bad, 'Інші два фото прийнято.'] }); } else news([bad]);
      return;
    }
    s.photos = s.phone ? s.photos + 1 : s.goal;
    if (s.photos < s.goal) { open('photo', { replace: true, before: s.photos - base === 1 ? ['Перше фото прийнято.', 'Залишилося два.'] : ['Друге фото прийнято.', 'Залишилося одне.'] }); return; }
    s.silent = s.trouble === 'unknown' || !(s.draft.kind in KINDS);
    if (s.extra === null) s.own.push({ kind: s.draft.kind, name: s.draft.name, on: !s.silent });
    s.draft = null; trail = [];
    if (!s.silent) { s.update = 'later'; s.about = 'Пристрій підтвердив: тепер він знає вашу річ.'; }
    open('saved', { replace: true });
  }

  // ---- speech -------------------------------------------------------------------------------------
  const view = () => pages[now]();
  const blocksOf = (v) => v.blocks ?? (v.items?.length ? [{ items: v.items }] : []);
  const itemsOf = (v) => [...(v.next ? [v.next] : []), ...blocksOf(v).flatMap((b) => b.items)];
  /** The number of an item on its page. It never depends on the state of anything; what cannot be undone has none. */
  function digit(v, x) {
    if (v.field || v.careful || x === v.next) return 0;
    const n = blocksOf(v).flatMap((b) => b.items).indexOf(x) + 1;
    return n <= 8 ? n : 0;
  }
  const speaksDigits = () => s.keys && !s.phone;
  function itemSaid(v, x) {
    const n = speaksDigits() ? digit(v, x) : 0;
    if (x.on) return [`${named(x.t)}: ${x.on() ? 'увімкнено' : 'вимкнено'}${n ? `, ${UNITS[n]}` : ''}.`];
    if (x.says) return [`${x.says[0]}${n ? `: ${UNITS[n]}` : ''}.`, `${x.says[1]}.`];
    const t = x.own ? named(x.t) : x.t;
    if (/[?:]/.test(t)) return [t.endsWith('?') ? t : `${t}.`, ...(n ? [`${cap(UNITS[n])}.`] : [])];
    return [`${t}${n ? `: ${UNITS[n]}` : ''}.`];
  }
  const count = (n) => (n === 1 ? 'Один пункт.' : `${cap(UNITS[n])} ${n < 5 ? 'пункти' : 'пунктів'}.`);
  const skip = (title) => `${title}: ${s.phone ? 'проведіть униз' : 'клавіша Page Down'}.`;
  /** What can be chosen here, and how. */
  function choices(v, brief = s.level === 2) {
    const items = itemsOf(v), blocks = blocksOf(v), enter = (x) => `${x.t}: ${s.phone ? 'торкніться двічі' : 'Enter'}.`;
    if (v.field) return [s.phone ? 'Напишіть і натисніть на клавіатурі «Далі».' : 'Напишіть і натисніть Enter.'];
    if (!items.length) return brief ? [] : [s.phone ? 'Щоб повернутися, натисніть «Назад».' : 'Назад: Escape.'];
    if (v.explain) return items.flatMap((x, i) => [...(i ? itemSaid(v, x) : [enter(x)]), x.about]);
    if (!v.menu) return [enter(items[0]), ...(brief ? [] : [...items.slice(1).flatMap((x) => itemSaid(v, x)), ...(items.length > 1 && (s.phone || v.careful || !s.keys) ? [s.phone ? 'Інші: проведіть праворуч.' : 'Інші: стрілка вниз.'] : [])])];
    const [block, more] = blocks, first = v.next ? [enter(v.next)] : [], names = block.items.flatMap((x) => itemSaid(v, x));
    const head = block.title ? [`${block.title}.`] : [count(block.items.length)];
    if (brief) return [...first, ...(v.next ? [] : [...head, ...itemSaid(v, block.items[0])])];
    return [...first, ...head, ...names, ...(more ? [skip(more.title)] : []), ...(speaksDigits() ? [] : [s.phone ? 'Щоб вибрати, проведіть праворуч.' : 'Щоб вибрати, натисніть стрілку вниз.'])];
  }
  /** Where am I, what is it for, what do I do, what happens next: as much of it as the person has asked for. */
  function spoken(v) {
    const full = s.level === 0, brief = s.level === 2;
    const [n, all, extra, word] = v.step ?? [];
    return [
      ...(v.step ? [`${word ? `Частина ${['', 'перша', 'друга', 'третя'][n]}` : `Крок ${ORDER[n]}`} із ${OF[all]}${extra ? `, ${extra}` : ''}.`] : []),
      ...(v.titleSaid ?? [/[?!]$/.test(v.title) ? v.title : `${v.title}.`]), ...(v.status ? status() : []),
      ...(full ? aloud(v.why) : []), ...aloud(v.tell), ...(brief ? [] : aloud(v.what)), ...aloud(v.list), ...(v.codeSaid ?? []), ...(full ? aloud(v.then) : []),
      ...(v.note ? [v.note] : []), ...choices(v),
    ];
  }
  function say(texts, after = false) {
    if (!s.voice) return;
    said = after ? [...said, ...texts] : texts;
    events.say(texts, { after, speed: s.site });
  }
  const hush = () => events.say([], { speed: s.site });
  /** Something has happened on the same page. It is shown, read by a screen reader and said aloud. */
  function news(texts, { after = false, as = texts.join(' '), quiet = false } = {}) {
    const e = el('#news');
    e.textContent = ''; e.className = quiet ? 'more' : '';
    setTimeout(() => { e.textContent = as; }, 60);
    say(texts, after);
  }
  /** More about what was named last, or about the whole page. */
  function details() {
    const v = view(), b = document.activeElement, x = b?.dataset?.i === undefined ? null : itemsOf(v)[b.dataset.i];
    if (x?.about) { news([...itemSaid(v, x), x.about], { quiet: true, as: `${x.t}. ${x.about}` }); return; }
    const parts = [...(v.why ?? []), ...(v.tell ?? []), ...(v.what ?? []), ...(v.then ?? [])];
    const block = blocksOf(v).find((y) => y.items.some((z) => z.about)), each = v.menu && block ? block.items.filter((y) => y.about) : [];
    if (!parts.length && !each.length) { news(['Тут усе вже сказано.'], { quiet: true }); return; }
    news([...aloud(parts), ...each.flatMap((y) => [/[?]$/.test(y.t) ? y.t : `${y.t.split(':')[0]}.`, y.about])], { quiet: true, as: [...written(parts), ...each.map((y) => `${y.t}: ${y.about}`)].join(' ') });
  }
  const howToChoose = () => (itemsOf(view()).length ? [s.phone ? 'Щоб вибрати, проведіть праворуч.' : speaksDigits() ? 'Щоб вибрати, натисніть цифру або стрілку вниз.' : 'Щоб вибрати, натисніть стрілку вниз.'] : [s.phone ? 'Щоб повернутися, натисніть «Назад».' : 'Назад: Escape.']);

  // ---- drawing ------------------------------------------------------------------------------------
  const el = (selector) => root.querySelector(selector);
  /** The page first, then the way around, then the profile and the voice: arrows and swipes reach everything. */
  const actions = () => ['main button', 'nav button:not([hidden])', '.profile:not([hidden])', '.voice'].flatMap((x) => [...root.querySelectorAll(x)]);
  const tone = () => (!s.paired ? 'none' : ['failed', 'refused'].includes(s.update) || ['offline', 'pay'].includes(s.trouble) ? 'bad' : pending() ? 'wait' : 'good');
  const mark = '<svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><path d="M5 27C5 17 27 21 27 11" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 7"/><circle cx="27" cy="6" r="4" fill="var(--mark)"/></svg>';
  /** The camera on its strap; its light shows what the words beside it say. */
  const picture = () => '<svg class="picture" viewBox="0 0 220 120" aria-hidden="true"><path d="M0 34C46 4 70 44 76 58M220 34c-46-30-70 10-76 24" fill="none" stroke="var(--strap)" stroke-width="12"/><rect x="58" y="36" width="104" height="56" rx="18" fill="var(--body)"/><rect x="58" y="70" width="104" height="22" rx="11" fill="#0003"/><circle cx="92" cy="62" r="15" fill="#0b1524"/><circle cx="92" cy="62" r="8" fill="#2f6fd6"/><circle cx="88" cy="58" r="3" fill="#fff"/><circle cx="138" cy="62" r="7" fill="var(--light)"/></svg>';

  /** The frame stays between the pages, so a screen reader says only what is new. */
  function frame() {
    if (!el('form')) {
      root.innerHTML = `
        <header><button type="button" class="voice">Голос сайту</button><button type="button" class="logo">${mark}<span>SensePath</span></button><button type="button" class="profile">Профіль</button></header>
        <main><form novalidate role="presentation"></form></main>
        <p id="news" role="status"></p>
        <nav aria-label="Навігація"><button type="button" data-nav="back">Назад</button><button type="button" data-nav="home">На головну</button><button type="button" data-nav="again">Повторити</button><button type="button" data-nav="more">Детальніше</button><button type="button" data-nav="how">Як керувати</button><button type="button" data-nav="speak">Сказати команду</button></nav>`;
    }
    const v = view(), inside = !['start', 'welcome'].includes(now);
    el('.voice').setAttribute('aria-pressed', s.voice);
    el('.profile').hidden = !s.signedIn;
    el('.logo').setAttribute('aria-label', inside ? 'SensePath, головна сторінка' : 'SensePath');
    el('.logo').disabled = !inside;
    el('nav').hidden = !!v.bare;
    el('[data-nav=back]').hidden = now === 'home' || (!aside && trail.length === 0);
    el('[data-nav=home]').hidden = !inside || now === 'home';
    el('[data-nav=again]').hidden = !s.voice;
    el('[data-nav=how]').hidden = now === 'how';
    el('[data-nav=speak]').hidden = !s.commands || !s.signedIn || now === 'speak';
  }
  const text = (value) => { const e = document.createElement('i'); e.textContent = value; return e.innerHTML; };
  /** At the detailed level each step answers the same questions in the same order. */
  function told(v, before) {
    const full = s.level === 0, brief = s.level === 2, line = (label, list) => { const t = written(list).join(' '); return t ? `<p>${v.step && full && label ? `<b>${label}</b> ` : ''}${text(t)}</p>` : ''; };
    return [before ? `<p class="before">${text(written(before).join(' '))}</p>` : '', v.status ? line('', status()) : '', full ? line('Для чого.', v.why) : '', line(v.task ? 'Що зробити.' : '', v.tell), brief ? '' : line(v.task ? '' : 'Що зробити.', v.what),
      v.list ? `<ul class="plain">${written(v.list).map((x) => `<li>${text(x)}</li>`).join('')}</ul>` : '', v.code ? `<p class="code">${v.code}</p>` : '', full ? line('Що далі.', v.then) : ''].join('');
  }
  function button(v, x, i) {
    const n = s.keys && !s.phone ? digit(v, x) : 0, hint = x.hint ?? (s.level === 0 && x.about);
    return `<button type="${v.field && i === 0 ? 'submit' : 'button'}" data-i="${i}"${x.on ? ` role="switch" aria-checked="${x.on()}"` : ''}${x === v.next ? ' class="next"' : ''}>${n ? `<kbd aria-hidden="true">${n}</kbd>` : ''}<span><em>${text(x.t)}</em>${hint ? `<small>${text(hint)}</small>` : ''}</span>${x.on ? `<b aria-hidden="true">${x.on() ? 'увімкнено' : 'вимкнено'}</b>` : ''}</button>`;
  }
  let shown = '';
  function render(before) {
    const v = view(), [n, all, extra, word] = v.step ?? [];
    shown = told(v);
    frame();
    let i = v.next ? 1 : 0;
    const blocks = blocksOf(v).map((b, k) => {
      const list = b.items.map((x) => button(v, x, i++));
      return `<section class="${b.quick ? 'quick' : ''}"${b.title ? ` aria-labelledby="block${k}"` : ''}>${b.title ? `<h2 tabindex="-1" id="block${k}">${b.title}</h2>` : ''}${list.length > 2 || b.title ? `<ul>${list.map((x) => `<li>${x}</li>`).join('')}</ul>` : list.join('')}</section>`;
    }).join('');
    el('form').className = `${now}${v.status ? ' has-status' : ''}${v.menu ? ' menu' : ''}${s.level === 0 ? ' full' : ''}`;
    el('form').innerHTML = `
      <div class="about">
        ${v.step ? `<p class="step" id="step">${word ?? 'Крок'} ${n} із ${all}${extra ? `, ${extra}` : ''}</p><div class="track" aria-hidden="true">${Array.from({ length: all }, (_, k) => `<i${k < n ? ' class="on"' : ''}></i>`).join('')}</div>` : ''}
        <h1 tabindex="-1" id="title" aria-describedby="step text note">${v.field ? `<label for="field">${text(v.title)}</label>` : text(v.title)}</h1>
        ${v.status ? `<div class="status ${tone()}">${picture()}<div id="text">${told(v, before)}</div></div>${v.facts ? `<dl>${factRows()}</dl>` : ''}` : `<div id="text">${told(v, before)}</div>`}
        ${v.next ? button(v, v.next, 0) : ''}
      </div>
      <div class="do">
        ${v.field ? `<input id="field" type="${v.field.type}" autocomplete="${v.field.auto ?? 'off'}" enterkeyhint="next" aria-describedby="${v.step ? 'step ' : ''}text note error"><p id="error" role="alert"></p>` : ''}
        ${blocks}
        ${v.note ? `<p class="note" id="note">${v.note}</p>` : ''}
      </div>`;
    if (v.field) el('#field').value = typed[now] ?? v.field.value ?? '';
    el('#news').textContent = '';
    if (options.document) document.title = `${v.step ? `${word ?? 'Крок'} ${n} із ${all}. ` : ''}${v.title}${v.title === 'SensePath' ? '' : ' | SensePath'}`;
    events.screen(now, { ...s });
  }
  /** The words of the page change where they stand: the focus and the buttons do not move. */
  function refresh() {
    const v = view();
    if (now === 'update') el('#title').textContent = v.title;
    // Text that is only written again would make a screen reader read the whole title anew.
    if (told(v) !== shown) { shown = told(v); el('#text').innerHTML = shown; }
    if (el('dl')) el('dl').innerHTML = factRows();
    if (el('.status')) el('.status').className = `status ${tone()}`;
  }
  /** A switch changes in place: replaced by a new element, a screen reader would lose it. */
  function turned() {
    itemsOf(view()).forEach((x, i) => { if (!x.on) return; const b = el(`[data-i="${i}"]`); b.setAttribute('aria-checked', x.on()); b.querySelector('b').textContent = x.on() ? 'увімкнено' : 'вимкнено'; });
    frame();
  }
  const relabel = () => itemsOf(view()).forEach((x, i) => { el(`[data-i="${i}"] em`).textContent = x.t; });
  /** Where nothing is chosen yet, Enter must not press the first thing by surprise. */
  const startsOnTitle = (v) => !itemsOf(v).length || (v.menu && !v.next && s.level !== 2);
  function place() {
    const v = view(), quietly = { preventScroll: true };
    moving = true;
    root.scrollTop = 0;
    if (options.document) scrollTo(0, 0);
    if (v.field) { el('#field').focus(quietly); if (el('#field').value) el('#field').select(); }
    else if (s.voice ? !startsOnTitle(v) : now === 'start') el('[data-i="0"]').focus(quietly);
    else el('#title').focus(quietly);
    moving = false;
  }
  const facts = () => [
    ["Останній зв'язок", s.trouble === 'offline' ? 'вчора, 21:40' : 'сьогодні, 14:32'],
    ['Предметів', String([...Object.values(s.ready), ...s.own.map((o) => o.on)].filter(Boolean).length)],
    ['Гучність', `${s.volume} зі 100`],
  ];
  const factRows = () => facts().map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');

  // ---- moving -------------------------------------------------------------------------------------
  function open(name, { back: returning = false, replace = false, before } = {}) {
    aside = null;
    if (!s.signedIn && !OPEN.includes(name)) { s.after = name; open('email', { before: ['Для цього треба увійти.'] }); return; }
    if (now !== name && el('#field')) typed[now] = el('#field').value;
    if (!returning && !replace && now !== name && !['start', 'speak', 'how', 'lab'].includes(now)) {
      if (now === 'words') trail = [];
      else if (now !== 'welcome' && view().root) trail = s.walk ? [] : ['home'];
      else trail.push(now);
      if (options.history) try { history.pushState({ n: trail.length }, ''); pushed++; } catch { /* a frame without history */ }
    }
    if (name === 'home') { trail = []; s.walk = false; }
    if (s.walk && SETUP.includes(name)) s.setup = SETUP.indexOf(name) + 1;
    now = name;
    render(before); place();
    say([...aloud(before), ...spoken(view())]);
    if (name === 'pair' && !(s.walk && s.paired)) later(options.pairAfter ?? 20000, answered);
  }
  function answered() {
    if (now !== 'pair') return;
    if (s.trouble === 'code' || s.trouble === 'offline') { open('expired', { replace: true }); return; }
    s.paired = true; changed('Пристрій готовий.');
    if (s.walk) onward(['Пристрій підключено.']); else open('paired', { replace: true });
  }
  function back(quiet = false, before) {
    if (now === 'start' || now === 'welcome' || (now === 'home' && !quiet)) { hush(); return; }
    open(aside ?? trail.pop() ?? 'home', { back: true, before });
  }
  /** Pages that can be called from anywhere and return to the same place. */
  function visit(name) {
    if (now === name) { say(said); return; }
    const from = aside ?? now;
    open(name, { replace: true });
    aside = from; frame();
  }
  function home(before) { if (['start'].includes(now)) return; open('home', { back: true, before }); }

  function begin(voice) {
    s.voice = voice; now = 'welcome'; render(); place();
    if (voice) say(['Це макет, справжніх дій він не робить.', s.phone ? 'Сайт говоритиме з вами. Замовкне він від дотику двома пальцями.' : 'Сайт говоритиме з вами. Замовкне він від клавіші Control.', ...spoken(view())]);
  }
  function toggleVoice() {
    s.voice = !s.voice; if (now === 'siteVoice') turned(); else frame();
    if (s.voice) say(['Сайт говоритиме з вами.', ...spoken(view())]); else { hush(); news(['Голос сайту вимкнено.']); }
  }
  function press(i) {
    const v = view(), x = itemsOf(v)[i];
    if (v.field && i === 0) {
      const { value } = el('#field'), result = v.field.check(value);
      if (result !== true) { el('#error').textContent = result; el('#field').setAttribute('aria-invalid', 'true'); el('#field').setAttribute('aria-describedby', 'error'); el('#field').focus(); say([result]); return; }
      const page = now;
      x.act(value);
      // What was typed is kept until it has been used: a mistake or a lost connection must not cost it.
      if (now !== page && page !== 'email') delete typed[page];
      return;
    }
    if (x.act) x.act(); else go(x.go);
  }
  /** Pages that begin a change say at once when it cannot be made, not after five steps. */
  function go(name, force = false) {
    if (!s.signedIn) { open(name); return; }
    if (name === 'kind' && !allowed()) return;
    if (name === 'pair' && !online()) return;
    if (name === 'update') {
      if (!s.paired) { open('pair', { before: ['Щоб встановити зміни, спершу підключіть пристрій.'] }); return; }
      if (force || ['later', 'failed', 'refused'].includes(s.update)) { if (!allowed()) return; if (!force && s.update !== 'later') s.trouble = 'none'; changed(); }
    }
    open(name);
  }
  /** What a person can ask for in their own words, when they have turned voice control on. */
  function command(words) {
    const w = words.toLowerCase(), has = (...list) => list.some((x) => w.includes(x));
    const run = (name, t) => { open(name); itemsOf(view()).find((x) => x.t === t).act(); };
    if (has('гучніш', 'голосніш')) run('volume', 'Гучніше');
    else if (has('тихіш')) run('volume', 'Тихіше');
    else if (has('докладн', 'детальн')) { s.level = 0; news(['Пояснення: докладно.']); }
    else if (has('стисл', 'коротш')) { s.level = 2; news(['Пояснення: стисло.']); }
    else if (has('стан')) open('state');
    else if (has('онов')) go('update');
    else if (has('що') && has('впізна', 'розпізна')) open('current');
    else if (has('вимкни', 'прибери') && Object.keys(s.ready).some((x) => w.includes(x.toLowerCase().slice(0, 4)))) { open('current'); const x = itemsOf(view()).find((y) => w.includes(y.t.toLowerCase().slice(0, 4))); if (x.on()) x.act(); }
    else if (has('дода')) { const kind = Object.keys(KINDS).find((k) => w.includes(k.toLowerCase().slice(0, 4))); if (!allowed()) return; if (kind) { s.draft = { kind, name: KINDS[kind].name }; s.photos = 0; s.goal = 3; s.extra = null; s.tried = false; open(s.trouble === 'unknown' ? 'unknown' : s.consent ? 'photo' : 'consent'); } else open('kind'); }
    else if (has("під'єдна", 'підʼєдна', 'підключ')) go('pair');
    else if (has('навчи', 'урок', 'як ')) open('learn');
    else if (has('підтримк')) open('support');
    else if (has('допомог')) open('help');
    else if (has('назад')) back();
    else if (has('головн')) home();
    else news(['Не розумію цієї команди.', 'Нічого не змінено.']);
  }

  // ---- keys, clicks, touch ------------------------------------------------------------------------
  const precedes = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  function stepBy(by) {
    const list = actions(), here = document.activeElement;
    let at = list.indexOf(here);
    // From a heading the arrows go to the item just after it or just before it.
    if (at < 0 && root.contains(here)) { const after = list.findIndex((x) => precedes(here, x)); at = by > 0 ? after - 1 : after; }
    list[Math.max(0, Math.min(list.length - 1, at + by))].focus();
  }
  /** Over the rest of this group to the next one, and from the last one to the buttons at the bottom. */
  function nextBlock(by) {
    // The first group is read together with the page.
    const stops = [el('#title'), ...root.querySelectorAll('section + section h2'), root.querySelector('nav button:not([hidden])')].filter(Boolean), here = document.activeElement;
    const target = by > 0 ? stops.find((x) => x !== here && precedes(here, x)) : stops.findLast((x) => x !== here && precedes(x, here) && !x.contains(here));
    (target ?? stops.at(by > 0 ? -1 : 0)).focus({ preventScroll: false });
  }
  const nav = { back: () => goBack(), again: () => say(said), more: () => details(), how: () => visit('how'), speak: () => visit('speak'), home: () => home() };
  function key(event) {
    const k = event.key;
    if (event.altKey && event.code === 'KeyE' && now !== 'start') { event.preventDefault(); visit('lab'); return; }
    if (event.altKey && event.code === 'KeyV' && s.commands && s.signedIn) { event.preventDefault(); events.press('Alt+V'); visit('speak'); return; }
    if (['Shift', 'Alt', 'Meta', 'CapsLock'].includes(k) || event.altKey || event.metaKey) return;
    if (k === 'Control') { hush(); return; }
    if (event.ctrlKey) return;
    const field = event.target.id === 'field';
    // A key that is held down must not answer the next question too.
    if (event.repeat && !field && (k === 'Enter' || k === ' ' || /^\d$/.test(k))) { event.preventDefault(); return; }
    if (!(field && (k.length === 1 || k === 'Backspace'))) events.press(k);
    if (now === 'start') {
      if (k === 'Tab') return;
      const quiet = k === 'Escape' || ((k === 'Enter' || k === ' ') && event.target.dataset?.i === '1');
      event.preventDefault(); begin(!quiet); return;
    }
    const act = (what) => { event.preventDefault(); what(); };
    if (k === 'Escape') { act(goBack); return; }
    if (s.keys && !field && k === '0') { act(() => home()); return; }
    if (s.keys && !field && /^[1-8]$/.test(k)) {
      const v = view(), i = itemsOf(v).findIndex((x) => digit(v, x) === +k);
      act(() => (i < 0 ? news(['Тут немає такої цифри.']) : press(i))); return;
    }
    if (!s.voice) return; // the browser and the screen reader do the rest
    if (k === 'Enter' && ['H1', 'H2'].includes(event.target.tagName)) act(() => say(howToChoose()));
    else if (k === 'ArrowDown') act(() => stepBy(1));
    else if (k === 'ArrowUp') act(() => { if (el('#field') && actions().indexOf(event.target) <= 0) el('#field').focus(); else stepBy(-1); });
    else if (k === 'PageDown') act(() => nextBlock(1));
    else if (k === 'PageUp') act(() => nextBlock(-1));
    else if (field || !s.keys) return;
    else if (k === 'ArrowRight') act(details);
    else if (k === '9') act(nav.again);
    else if (k === '?') act(nav.how);
    else if (k === '+' || k === '-') act(() => { s.site = Math.max(1, Math.min(1.5, s.site + (k === '+' ? 0.25 : -0.25))); say(said); });
  }
  /** Through the history of the browser, so that both ways back agree; a frame that ignores it still goes back. */
  let pushed = 0, leaving = null;
  function goBack() {
    if (aside || !pushed || !trail.length || now === 'home') { back(); return; }
    leaving = setTimeout(() => { leaving = null; back(); }, 300);
    history.back();
  }
  root.addEventListener('keydown', key);
  root.addEventListener('submit', (e) => { e.preventDefault(); press(0); });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || held === 'done') { held = null; return; }
    if (b.matches('.voice')) { if (now === 'start') begin(true); else toggleVoice(); }
    else if (b.matches('.profile')) open('profile');
    else if (b.matches('.logo')) home();
    else if (b.dataset.nav) nav[b.dataset.nav]();
    else if (b.type === 'button') press(+b.dataset.i);
  });
  /** The page with the troubles opens after a long press on the name of the site, too. */
  let held = null;
  root.addEventListener('pointerdown', (e) => { if (e.target.closest('.logo') && now !== 'start') held = setTimeout(() => { held = 'done'; visit('lab'); }, 1200); });
  for (const end of ['pointerup', 'pointercancel']) root.addEventListener(end, () => { if (held !== 'done') { clearTimeout(held); held = null; } });
  /** Whatever gets the focus is named, whichever key brought it there: Enter does what was heard last. */
  root.addEventListener('focusin', (e) => {
    if (moving || !s.voice) return;
    const v = view(), b = e.target.closest('button');
    if (e.target.id === 'field') { say([/[?!]$/.test(v.title) ? v.title : `${v.title}.`, ...choices(v)]); return; }
    if (e.target.id === 'title') { say(spoken(v)); return; }
    if (e.target.tagName === 'H2') { const at = [...root.querySelectorAll('h2')].indexOf(e.target), all = blocksOf(v), titled = all.filter((x) => x.title), rest = titled[at + 1]; say([`${titled[at].title}.`, ...titled[at].items.flatMap((x) => itemSaid(v, x)), ...(rest ? [skip(rest.title)] : [])]); return; }
    if (!b) return;
    if (b.dataset.i !== undefined) { const x = itemsOf(v)[b.dataset.i]; say([...itemSaid(v, x), ...(s.level === 0 && x.about ? [x.about] : [])]); return; }
    say([b.matches('.voice') ? 'Голос сайту: увімкнено.' : b.matches('.logo') ? 'На головну.' : `${b.textContent}.`]);
  });
  if (options.history) addEventListener('popstate', () => { clearTimeout(leaving); leaving = null; pushed = Math.max(0, pushed - 1); if (now !== 'start') back(true); });

  // Only for a phone without a screen reader. With TalkBack or VoiceOver the page is an ordinary one.
  const gesture = {
    next: () => stepBy(1), previous: () => stepBy(-1), block: () => nextBlock(1), more: () => details(), any: () => now === 'start' && begin(true),
    double: () => { if (now === 'start') { begin(true); return; } const e = document.activeElement; if (e.id === 'field') press(0); else if (['H1', 'H2'].includes(e.tagName)) say(howToChoose()); else e.click(); },
  };
  if (options.touch) {
    let from, last = 0, touched;
    root.addEventListener('touchstart', (e) => { from = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: performance.now(), n: e.touches.length, scroll: scrollY }; }, { passive: true });
    root.addEventListener('touchend', (e) => {
      const at = performance.now();
      if (!from || at - from.at < 20) return; // a screen reader presses by itself
      if (now === 'start') { if (!e.target.closest('[data-i="1"]')) { e.preventDefault(); events.press('дотик'); begin(true); } return; }
      if (!s.voice || e.target.closest('input')) return;
      e.preventDefault();
      const dx = e.changedTouches[0].clientX - from.x, dy = e.changedTouches[0].clientY - from.y;
      if (from.n > 1) { if (Math.abs(dx) + Math.abs(dy) < 30) hush(); return; } // two fingers that move scroll the page
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { events.press('помах'); gesture[dx > 0 ? 'next' : 'previous'](); }
      else if (Math.abs(dy) > 70) { events.press('помах'); scrollTo(0, from.scroll); gesture[dy > 0 ? 'block' : 'more'](); }
      else if (at - last < 400) { last = 0; clearTimeout(touched); events.press('подвійний дотик'); gesture.double(); }
      // One touch names what is under the finger, but only when it is clear that a second one is not coming:
      // a double touch anywhere presses what was named before.
      else { last = at; const b = e.target.closest('button'); touched = setTimeout(() => b?.focus(), 400); }
    });
  }

  function reset(state = {}, screen = 'start') {
    timers.forEach(clearTimeout); timers = []; trail = []; said = []; typed = {}; aside = null;
    s = { ...fresh(), ...state };
    open(screen, { back: true });
  }
  render();
  if (options.autofocus !== false) place();
  return {
    reset, answered, gesture, key, command, back, screen: () => now, state: () => s, names: Object.keys(pages), items: () => itemsOf(view()).map((x) => x.t), details, focusStart: place,
    listen(heard) { const { say: old } = events; events.say = (texts, how) => { heard(texts); old(texts, how); }; },
  };
}
Object.assign(globalThis, { createProto, TROUBLES });
