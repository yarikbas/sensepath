import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/i18n';
import { FakeSpeech } from '../../../testing/speech';
import { Narrator } from '../narrator/narrator';
import { SPEECH_OUTPUT } from '../voice/speech';
import { TOUCH_ONLY } from '../ui/touch';
import { Screen } from './screen';

describe('Screen', () => {
  let page: HTMLElement;
  let screen: Screen;

  const show = (html: string) =>
    (page.innerHTML = `<header><button>Асистент</button></header><main id="main-content">${html}</main>`);
  const texts = (elements: HTMLElement[]) => elements.map((el) => el.id);

  beforeEach(() => {
    page = document.createElement('div');
    document.body.append(page);
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [{ provide: SPEECH_OUTPUT, useValue: new FakeSpeech() }],
    });
    screen = TestBed.inject(Screen);
  });
  afterEach(() => page.remove());

  it('offers details on request instead of reading every choice description', () => {
    show('<app-choices><a href="/x">Мої конфігурації</a><p class="intro">Опис</p></app-choices>');
    for (const detailed of [true, false]) {
      expect(screen.read(detailed)).toContain('детальніше про');
      expect(screen.read(detailed)).not.toContain('Опис');
    }
  });

  it('leaves out the question of a field that stands before the title it reads from', () => {
    show(`<label for="s">Код</label><input id="s" inputmode="numeric">
      <h2 id="t">Картка</h2><p>Статус</p><button>Назад</button>`);
    const from = page.querySelector('#t');
    expect(screen.read(false, undefined, from)).toBe('Картка. Статус. Кнопка 1: «Назад».');
    expect(screen.read(false)).toContain('Enter');
  });

  it('gives the button that shows a password no digit and does not read the password', () => {
    show(`<label for="p">Пароль</label>
      <input id="p" type="text" autocomplete="current-password" value="Secret1">
      <app-show-password><button>Сховати пароль</button></app-show-password>
      <button id="b">Далі</button>`);
    expect(texts(screen.keyed())).toEqual(['b']);
    expect(screen.read(true)).not.toMatch(/Secret1|Сховати/);
    expect(screen.opening(true).join()).not.toMatch(/Secret1|Сховати/);
  });

  it('puts the main button first and the others after it, in the order of the page', () => {
    show(`<h1>Пакети</h1><a href="/x" id="a">Оновити</a>
      <button class="mat-mdc-unelevated-button" id="b">Зібрати</button>
      <button disabled id="c">Ні</button><div hidden><button id="d">Сховано</button></div>
      <button id="e">Видалити</button>`);
    expect(texts(screen.keyed())).toEqual(['b', 'a', 'e']);
    expect(screen.beginning()!.id).toBe('b');
  });

  it('tells the next step last and gives it no digit, so that the others keep theirs', () => {
    const menu = '<h1>Вітаємо</h1><a href="/a" id="a">Речі</a><a href="/b" id="b">Профіль</a>';
    show(menu);
    expect(texts(screen.keyed())).toEqual(['a', 'b']);
    show(
      `${menu}<section data-guide><h2>Наступний крок</h2>
        <a class="mat-mdc-unelevated-button" href="/c" id="c">Під’єднати пристрій</a></section>`,
    );
    expect(texts(screen.keyed())).toEqual(['a', 'b']);
    expect(screen.beginning()!.id).toBe('c');
    expect(screen.opening(true)).toEqual([
      'Вітаємо.',
      'Кнопка 1: «Речі».',
      'Кнопка 2: «Профіль».',
      'Наступний крок: Під’єднати пристрій. Натисніть Enter, і я одразу проведу вас через нього.',
    ]);
    expect(screen.read(true)).toMatch(/Кнопка 2: «Профіль»\. Наступний крок: .*нього\.$/);
  });

  it('gives no digit to what is not told', () => {
    show(`<h1>Звернення</h1><nav data-unsaid><a href="/a" id="a">Клієнт</a></nav>
      <button id="b">Надіслати</button>`);
    expect(texts(screen.keyed())).toEqual(['b']);
    expect(screen.read(true)).not.toContain('Клієнт');
  });

  it('starts with the field that is asked about', () => {
    show(`<form><label for="f">Код</label><input id="f">
      <app-dictate><button id="m">Диктувати</button></app-dictate>
      <button type="submit" class="mat-mdc-unelevated-button" id="s">Далі</button></form>`);
    expect(screen.beginning()!.id).toBe('f');
    expect(texts(screen.keyed())).toEqual(['s']);
    expect(texts(screen.controls())).toEqual(['f', 's']);
    expect(screen.read(true)).toBe('Код. Заповніть поле й натисніть Enter.');
    page.querySelector('input')!.value = '15';
    expect(screen.read(true)).toMatch(/^Код: 15\. .*Enter\.$/);
  });

  it('tells the name of the screen, its text and what each key does', () => {
    show(`<h1>Мої предмети</h1><p class="intro">Тут усе, що знає пристрій.</p>
      <p>Предметів: 2</p>
      <label><input type="checkbox" checked id="k"> Ключі</label>
      <ul><li><a href="/x">Додати предмети</a></li></ul>`);
    const all =
      'Мої предмети. Тут усе, що знає пристрій. Предметів: 2. Кнопка 1: «Ключі», позначено. Кнопка 2: «Додати предмети».';
    expect(screen.read(true)).toBe(all);
    expect(screen.read(false)).toBe(all.replace('Тут усе, що знає пристрій. ', ''));
  });

  it('opens with the current task, then the field, leaving optional instructions on request', () => {
    show(`<h1>Вхід</h1><p class="intro" data-on-request>Про лист.</p>
      <form><label>Пошта <input></label><button class="mat-mdc-unelevated-button">Далі</button></form>
      <button>Інший спосіб</button>`);
    expect(screen.opening(true)).toEqual([
      'Вхід.',
      'Пошта. Заповніть поле й натисніть Enter.',
      'Ще одну кнопку натискайте разом з Alt.',
      'Кнопка 2: «Інший спосіб».',
    ]);
    expect(screen.read(true)).toContain('Про лист.');
  });

  it('speaks the password title and instructions only once on arrival', () => {
    show(`<h1>Голосовий пароль</h1><p data-on-request>Про лист.</p>
      <form><label>Голосовий пароль, три слова з листа <input data-words-only></label>
      <button class="mat-mdc-unelevated-button">Увійти</button></form>`);
    expect(screen.opening(true)).toEqual([
      'Голосовий пароль, три слова з листа. Заповніть поле й натисніть Enter.',
    ]);
  });

  it('names only what has a key and counts the rest', () => {
    show(Array.from({ length: 12 }, (_, i) => `<button>Б${i}</button>`).join(''));
    expect(screen.read(true)).toMatch(/Кнопка 9: «Б8»\. .*3/);
    expect(screen.read(true)).not.toContain('Б9');
  });

  it('works with the open dialog alone; there Enter is the safe answer', () => {
    show('<button id="x">Видалити</button>');
    page.insertAdjacentHTML(
      'beforeend',
      `<div role="alertdialog"><h2>Видалити фото?</h2><p>Цю дію не можна скасувати.</p>
       <button cdkFocusInitial id="no">Скасувати</button>
       <button class="mat-mdc-unelevated-button" id="yes">Видалити</button></div>`,
    );
    expect(texts(screen.keyed())).toEqual(['no', 'yes']);
    expect(screen.read(true)).toBe(
      'Видалити фото? Цю дію не можна скасувати. Кнопка 1: «Скасувати». Кнопка 2: «Видалити».',
    );
  });

  it('waits until the page has drawn itself', async () => {
    show('');
    let isSettled = false;
    const settled = screen.settled().then(() => (isSettled = true));
    await new Promise((r) => setTimeout(r, 100));
    show('<h1>Пакети</h1>');
    await new Promise((r) => setTimeout(r, 100));
    expect(isSettled).toBe(false);
    await settled;
  });

  it('goes on waiting for a page that is still loading when a slow server takes its time', async () => {
    show('<p data-loading>Завантаження</p>');
    let isSettled = false;
    const settled = screen.settled().then(() => (isSettled = true));
    await new Promise((r) => setTimeout(r, 2300));
    expect(isSettled).toBe(false);

    show('<h1>Пакети</h1>');
    await settled;
  }, 10_000);

  it('tells an introduction once, and again only when it is asked for', () => {
    show(
      `<h1>Конфігурації</h1><p class="intro">Що шукає пристрій.</p><p>Речей: 5</p><button>Дім</button>`,
    );
    expect(screen.opening(true)).toContain('Що шукає пристрій.');
    expect(screen.opening(true)).toEqual(['Конфігурації.', 'Речей: 5.', 'Кнопка 1: «Дім».']);
    expect(screen.read(true)).toContain('Що шукає пристрій.');
  });

  it('names the part before its question, and only once', () => {
    show(`<h1>Підписка</h1><h2>Оплатити</h2><label>Місяців <select><option>1</option><option>2</option></select></label>
      <button class="mat-mdc-unelevated-button">Далі</button>`);
    expect(screen.opening(true).slice(0, 2)).toEqual(['Підписка.', 'Оплатити.']);
    show(`<h1>Голос</h1><h2>Гучність</h2><label>Гучність: 80% <input type="range" value="80" min="20" max="100" aria-valuetext="80%"></label>
      <button class="mat-mdc-unelevated-button">Зберегти</button>`);
    const said = screen.opening(true);
    expect(said).toHaveLength(2);
    expect(said[1]).toMatch(/^Гучність: 80%\. Від 20 до 100%\./);
  });

  it('says what can be chosen in a list and the limits of a share', () => {
    show(
      '<label>Мова <select><option>українська</option><option>англійська</option></select></label><button>Так</button>',
    );
    expect(screen.read(true)).toContain('Можна вибрати: українська, англійська.');
    show(
      `<label>Рух <select>${'<option>вгору</option>'.repeat(12)}</select></label><button>Так</button>`,
    );
    expect(screen.read(true)).toContain('Варіантів: 12.');
    show(
      '<label>Поріг: 50% <input type="range" min="0.2" max="0.95" step="0.05" value="0.5" aria-valuetext="50%"></label><button>Так</button>',
    );
    expect(screen.read(true)).toContain('Від 20 до 95%.');
  });

  it('starts with a slider or a list and says how to change it and what Enter does', () => {
    show(`<h2>Гучність</h2><form><label>Гучність: 80% <input type="range" value="80" aria-valuetext="80%" id="r"></label>
      <label>Мова <select id="s"><option>українська</option></select></label>
      <button class="mat-mdc-unelevated-button" id="b">Зберегти</button></form>`);
    expect(screen.beginning()!.id).toBe('r');
    expect(texts(screen.keyed())).toEqual(['b', 'r', 's']);
    expect(screen.read(true)).toBe(
      'Гучність. Кнопка 3: «Мова», українська. Кнопка 2: «Гучність: 80%». Щоб змінити значення, натискайте стрілку вліво або вправо. Кнопка 1: «Зберегти».',
    );
  });

  it('does not ask for a field that comes after a list', () => {
    show(`<label>Місяців <select id="s"><option>1</option></select></label>
      <label>Оплатити за іншу людину <input id="f"></label>
      <button class="mat-mdc-unelevated-button">Оплатити</button>`);
    expect(screen.beginning()!.id).toBe('s');
  });

  it('does not say the name of the field twice when it is the question as well', () => {
    show(`<h1>Реєстрація</h1><p class="step" data-unsaid>Крок 1 із 2</p><h2 class="question">Код</h2>
      <form><label>Код <input></label><button class="mat-mdc-unelevated-button">Далі</button></form>`);
    expect(screen.read(true)).toMatch(/^Реєстрація\. Код\. Заповніть/);
    // A form of questions does not say its own name.
    page
      .querySelector('main')!
      .append(Object.assign(document.createElement('app-parts'), { className: 'steps' }));
    expect(screen.read(true)).toBe('Код. Заповніть поле й натисніть Enter.');
  });

  it('does not say the name of the page after the button with the same name', () => {
    show('<h1>Профіль</h1><button>Вийти</button>');
    expect(screen.read(true)).toBe('Профіль. Кнопка 1: «Вийти».');
    void TestBed.inject(Narrator).say('Профіль');
    expect(screen.read(true)).toBe('Кнопка 1: «Вийти».');
  });

  it('leaves out what is only for the eye', () => {
    show('<h1>Вітаємо<span data-unsaid>, Олена</span>!</h1><p data-unsaid>olena@example.com</p>');
    expect(screen.read(true)).toBe('Вітаємо!');
  });

  it('announces Alt shortcuts while a person writes', () => {
    show(`<form><label>Пошта <input></label><button class="mat-mdc-unelevated-button">Далі</button>
      <button>Скасувати</button></form><a href="/x">Реєстрація</a>`);
    expect(screen.read(true)).toBe(
      'Інші кнопки натискайте разом з Alt. Кнопка 2: «Скасувати». Кнопка 3: «Реєстрація». Пошта. Заповніть поле й натисніть Enter.',
    );
  });

  it('names no keys on a phone', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        { provide: SPEECH_OUTPUT, useValue: new FakeSpeech() },
        { provide: TOUCH_ONLY, useValue: true },
      ],
    });
    screen = TestBed.inject(Screen);
    show(`<label>Пошта <input></label><button class="mat-mdc-unelevated-button">Далі</button>
      <button>Скасувати</button>`);
    expect(screen.read(true)).toBe('Далі. Скасувати. Пошта: порожньо.');
    show(
      `<label>Мова <select><option>українська</option></select></label><button>Зберегти</button>`,
    );
    expect(screen.read(true)).toBe('Зберегти. Мова: українська.');
  });

  it('tells the buttons in the order of their digits, also when the main one is the last on the page', () => {
    show(`<h1>Речі</h1><p>Натисніть на річ.</p><button>Ніж</button><p>Ваш предмет.</p>
      <button>Чашка</button><button class="mat-mdc-unelevated-button">Зберегти</button>`);
    expect(screen.opening(true)).toEqual([
      'Речі.',
      'Натисніть на річ.',
      'Кнопка 1: «Зберегти».',
      'Кнопка 2: «Ніж».',
      'Ваш предмет.',
      'Кнопка 3: «Чашка».',
    ]);
  });

  it('tells the words above a field before the field', () => {
    show(`<h1>Відновити пароль</h1><p class="intro">Ми надішлемо три слова.</p>
      <form><label>Пошта <input></label><p>Ми не пишемо зайвого.</p>
      <button class="mat-mdc-unelevated-button">Далі</button></form>`);
    expect(screen.opening(true)).toEqual([
      'Відновити пароль.',
      'Ми надішлемо три слова.',
      'Пошта. Заповніть поле й натисніть Enter.',
      'Ми не пишемо зайвого.',
    ]);
  });

  it('does not say the title of a part whose words are in its question', () => {
    show(`<h1>Дім</h1><h2>Додати річ</h2><form><label>Яку річ додати <input></label>
      <button class="mat-mdc-unelevated-button">Додати</button></form>`);
    expect(screen.opening(true)).toEqual([
      'Дім.',
      'Яку річ додати. Заповніть поле й натисніть Enter.',
    ]);
  });

  it('joins a name and its value, and puts no colon after a question', () => {
    show('<h1>Профіль</h1><dl><dt>Мова</dt><dd>українська</dd></dl><button>Вийти</button>');
    expect(screen.opening(true)).toEqual(['Профіль.', 'Мова: українська.', 'Кнопка 1: «Вийти».']);
    show('<form><label>Що сталося? <input value="мовчить"></label><button>Далі</button></form>');
    expect(screen.read(true)).toMatch(/^Що сталося\? мовчить\./);
  });

  it('keeps the title of a list next to its buttons', () => {
    show(`<form><label>Річ <input></label><button class="mat-mdc-unelevated-button">Додати</button></form>
      <h3>Мої предмети</h3><button>Ніж</button>`);
    expect(screen.opening(true).slice(1)).toEqual([
      'Ще одну кнопку натискайте разом з Alt.',
      'Мої предмети.',
      'Кнопка 2: «Ніж».',
    ]);
  });
});
