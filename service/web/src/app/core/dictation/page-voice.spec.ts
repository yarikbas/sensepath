import { TranslocoService } from '@jsverse/transloco';
import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/i18n';
import { FakeSpeech } from '../../../testing/speech';
import { Narrator } from '../narrator/narrator';
import { Back } from '../screens/back';
import { SPEECH_OUTPUT } from '../voice/speech';
import { TextField } from './fields';
import { PageVoice } from './page-voice';

describe('PageVoice', () => {
  let voice: PageVoice;
  let main: HTMLElement;
  const back = {
    way: vi.fn<() => object | null>(() => null),
    go: vi.fn(),
    closeWindow: vi.fn(() => false),
  };

  const $ = <T extends HTMLElement = HTMLInputElement>(selector: string) =>
    main.querySelector<T>(selector)!;

  function show(html: string): void {
    main.innerHTML = html;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        { provide: SPEECH_OUTPUT, useValue: new FakeSpeech() },
        { provide: Back, useValue: back },
      ],
    });
    localStorage.clear();
    // The person has heard the whole guide in this visit, except where a test is about it.
    sessionStorage.setItem('sensepath.dictationGuide', 'told');
    back.go.mockClear();
    voice = TestBed.inject(PageVoice);
    main = document.createElement('main');
    main.id = 'main-content';
    document.body.append(main);
  });

  afterEach(() => main.remove());

  it('says that a link leads to the page which is already open', () => {
    show('<a href="/">Головна</a>');
    TestBed.inject(Narrator).set(true);

    expect(voice.handle('натисни Головна')).toBe('Ви вже тут: Головна.');
  });

  it('leaves the three words of a letter to their page, also after another field was open', () => {
    show('<label>Пароль <input type="password"></label>');
    voice.begin($('input'));
    show('<label>Слова <input data-own-voice></label>');
    $('input').focus();
    expect(voice.takes('яблуко річка кіт')).toBe(false);
    expect(voice.insist('яблуко річка кіт')).toBeNull();
    expect(voice.handle('очистити')).toBeNull();

    show('<label>Пароль <input type="password"></label>');
    voice.begin($('input'), true);
    show('<label>Слова <input data-own-voice></label>');
    $('input').focus();
    expect(voice.takes('яблуко річка вікно')).toBe(false);
    expect($('input').value).toBe('');
  });

  it('starts the next step of the page with «далі»', () => {
    show('<a href="/x">Профіль</a><section data-guide><button>Під’єднати</button></section>');
    const pressed = vi.fn();
    $('button').onclick = pressed;
    expect(voice.handle('далі')).toBeNull();
    TestBed.inject(Narrator).set(true);
    voice.handle('далі');
    expect(pressed).toHaveBeenCalledOnce();
  });

  it('takes «тихо» and «повтори» as commands while the person dictates, not as words', () => {
    show('<label>Назва <input></label>');
    voice.handle('ввести в форму');
    voice.handle('мої ключі');

    expect(voice.handle('повтори')).toContain('Мої ключі');
    voice.handle('тихо');

    expect(voice.field()).toBeNull();
    expect($('input').value).toBe('Мої ключі');
  });

  it('keeps near commands and incomplete edits out of the email address', () => {
    show('<label>Пошта <input type="email" value="ivan@example.com"></label>');
    const input = $('input');
    voice.begin(input, true);
    for (const command of ['скасуй останнє', 'прочитай побукох', 'заміни 1 ігрок']) {
      expect(voice.handle(command)).toBeTruthy();
      expect(input.value).toBe('ivan@example.com');
    }
    voice.handle('заміни айна ігрик');
    expect(input.value).toBe('yvan@example.com');
    voice.handle('закінчити ведення');
    expect(voice.field()).toBeNull();
  });

  it('asks again instead of appending a broken replacement', () => {
    show('<label>Опис <textarea></textarea></label>');
    const input = $<HTMLTextAreaElement>('textarea');
    input.value = 'синій';
    voice.begin(input, true);
    expect(voice.handle('замінець ловосині на зелений')).toContain('Повторіть');
    expect(input.value).toBe('синій');
  });

  it('requires confirmation before appending unexpected words to a complete address', () => {
    show('<label>Пошта <input type="email" value="ivan@example.com"></label>');
    const input = $('input');
    voice.begin(input, true);
    voice.handle('невідомі слова');
    expect(voice.waiting).toBe(true);
    voice.handle('ні');
    expect(input.value).toBe('ivan@example.com');
    voice.handle('невідомі слова');
    input.value = 'changed@example.com';
    voice.handle('так');
    expect(input.value).toBe('changed@example.com');
  });

  it('preserves ordinary text even if another hypothesis is a command', () => {
    show('<label>Опис <textarea></textarea></label>');
    const input = $<HTMLTextAreaElement>('textarea');
    voice.begin(input, true);
    const phrase = 'прочитай море';
    expect(voice.selectTranscript(phrase, ['прочитай поле'])).toBe(phrase);
    voice.handle(phrase);
    expect(input.value.toLowerCase()).toBe(phrase);
  });

  it('asks about the only viable letter alternative before changing an email', () => {
    TestBed.inject(TranslocoService).setActiveLang('en');
    show('<label>Email <input type="email" value="ivan@example.org"></label>');
    const input = $('input');
    voice.begin(input, true);
    expect(voice.handle('replace the first letter I was why')).toContain('position 1');
    expect(input.value).toBe('ivan@example.org');
    voice.handle('no');
    const first = 'replace I with white';
    const options = ['replace I with y', 'replace I with Wight'];
    expect(voice.handle(first, options)).toContain('position 1');
    expect(input.value).toBe('ivan@example.org');
    voice.handle('no');
    expect(input.value).toBe('ivan@example.org');
    voice.handle(first, options);
    voice.handle('yes');
    expect(input.value).toBe('yvan@example.org');
    voice.handle('replace y with white', ['replace y with i', 'replace y with j']);
    expect(voice.waiting).toBe(false);
    expect(input.value).toBe('yvan@example.org');
  });

  it('only promotes nearby read-only alternatives during dictation', () => {
    show('<label>Пошта <input type="email"></label>');
    const read = ['прочитай поле'];
    expect(voice.selectTranscript('прочитай море', read)).toBe('прочитай море');
    voice.begin($('input'), true);
    expect(voice.selectTranscript('прочитай море', read)).toBe('прочитай поле');
    expect(voice.selectTranscript('не прочитай поле', read)).toBe('не прочитай поле');
    expect(voice.selectTranscript('очисти пола', ['очисти поле'])).toBe('очисти пола');
  });

  const FORM = `<form>
    <label>Назва <input type="text" maxlength="20"></label>
    <label>Опис <textarea></textarea></label>
    <label>Пошта <input type="email"></label>
    <button type="submit">Зберегти</button></form>`;

  it('leaves what it does not know to others', () => {
    show(FORM);
    expect(voice.handle('датасети')).toBeNull();
    expect(voice.handle('гучність 60')).toBeNull();
  });

  it('leaves the three words to the dedicated field even after a form command', () => {
    show('<label>Три слова <input data-own-voice data-words-only></label>');
    expect(voice.handle('ввести форму')).toContain('Скажіть три слова');
    expect(voice.takes('яблуко море літак')).toBe(false);
  });

  it('fills in a form field by field and leads to its button', () => {
    show(FORM);
    const typed = vi.fn();
    $('input').addEventListener('input', typed);
    expect(voice.handle('ввести в форму')).toBe(
      'Назва. Говоріть. Коли скажете «закінчити введення», я прочитаю, що записав.',
    );
    expect(document.activeElement).toBe($('input'));
    expect(voice.handle('мої ключі')).toBe('');
    expect($('input').value).toBe('Мої ключі');
    expect(typed).toHaveBeenCalledTimes(1);

    expect(voice.handle('Далі.')).toBe('Опис. Говоріть.');
    voice.handle('від дому кома з брелоком');
    expect($<HTMLTextAreaElement>('textarea').value).toBe('Від дому, з брелоком');

    expect(voice.handle('далі')).toMatch(/^Пошта\. Говоріть\. Знак «@»/);
    expect(voice.handle('олена равлик джимейл крапка ком')).toBe('');
    expect(voice.handle('прочитай по буквах')).toBe(
      'o, l, e, n, a, равлик, g, m, a, i, l, крапка, c, o, m',
    );

    const pressed = vi.fn((e: Event) => e.preventDefault());
    $('button').addEventListener('click', pressed);
    expect(voice.handle('далі')).toBe('');
    expect(pressed).toHaveBeenCalledOnce();
    expect(voice.field()).toBeNull();
  });

  it('is silent while the person dictates, reads it once at the end and explains only once', () => {
    show(FORM);
    voice.handle('ввести в форму');
    expect(['мої ключі', 'від дому'].map((said) => voice.handle(said))).toEqual(['', '']);
    expect(voice.handle('закінчити введення')).toMatch(
      /^Записано: Мої ключі від дому\. Якщо все правильно, скажіть «далі»/,
    );
    expect(voice.field()).toBeNull();
    // Now the words are not for the field, but the commands still are.
    expect(voice.handle('гучність')).toBeNull();
    expect(voice.insist('гучність')).toContain('спершу скажіть «ввести в форму»');
    expect(voice.takes('стоп')).toBe(false);
    expect(voice.handle('заміни першу літеру м на т')).toBe('Записано: Тої ключі від дому.');
    expect(voice.handle('заміни щ на т')).toBe(
      'Я почув «заміни щ на т». Такої літери чи слова в полі немає.',
    );
    expect(voice.handle('очистити')).toBe('Поле порожнє. Скажіть «ввести в форму» і диктуйте.');
    voice.handle('ввести в форму');
    expect(voice.field()).toBe($('input'));
    voice.handle('сумка');
    expect(voice.handle('закінчити введення')).toBe('Записано: Сумка.');
  });

  it('asks about the field of a new screen and waits for the wish to write', () => {
    show(FORM);
    expect(voice.begin($<HTMLElement>('input') as TextField)).toBe(
      'Назва. Щоб диктувати, скажіть «ввести в форму», або пишіть на клавіатурі. Enter натискає кнопку: «Зберегти».',
    );
    expect(voice.field()).toBeNull();
    expect(voice.handle('мої ключі')).toBeNull();
    expect($('input').value).toBe('');
    expect(voice.begin($<HTMLElement>('input') as TextField, true)).toContain('Говоріть.');
    voice.handle('ключі');
    expect(voice.begin($<HTMLElement>('input') as TextField)).toContain(
      'Назва: Ключі. Якщо все правильно',
    );
    expect(voice.handle('далі')).toContain('Опис. Щоб диктувати, скажіть «ввести в форму»');
  });

  it('asks which occurrence to change and protects subsequent keyboard edits', () => {
    show(FORM);
    const email = $('[type=email]');
    email.value = 'anna@gmail.com';
    voice.handle('поле пошта');
    expect(voice.handle('заміни а на о')).toContain('позиція 4');
    expect(email.value).toBe('anna@gmail.com');
    voice.handle('два');
    expect(email.value).toBe('anno@gmail.com');
    voice.handle('заміни н на м');
    email.value = 'new@example.org';
    voice.handle('два');
    expect(email.value).toBe('new@example.org');
  });

  it.each([
    ['uk', 'скасую останні'],
    ['en', 'and do the last'],
  ])('protects keyboard input on %s voice undo', (language, command) => {
    TestBed.inject(TranslocoService).setActiveLang(language);
    show('<label>Email <input type="email" value="john"></label>');
    const input = $('input');
    voice.begin(input, true);
    voice.handle('x');
    expect(input.value).toBe('johnx');
    voice.handle(command);
    expect(input.value).toBe('john');
    voice.handle('x');
    input.value = 'manually-edited';
    voice.handle(command);
    expect(input.value).toBe('manually-edited');
  });

  it('removes the only letter and can undo it', () => {
    show(FORM);
    $('input').value = 'A';
    voice.handle('поле назва');
    voice.handle('видали останню літеру');
    expect($('input').value).toBe('');
    voice.handle('скасуй останнє');
    expect($('input').value).toBe('A');
  });

  it('writes Latin letters when an address is corrected', () => {
    show(FORM);
    $('[type=email]').value = 'iaryk@gmail.com';
    voice.handle('поле пошта');
    expect(voice.handle('заміни першу літеру і на ігрек')).toBe(
      'Записано: y, a, r, y, k, равлик, g, m, a, i, l, крапка, c, o, m.',
    );
    expect($('[type=email]').value).toBe('yaryk@gmail.com');
  });

  it('spells the email on review and completion, leaving the actual address intact', () => {
    show(
      '<form><label>Пошта <input type="email"></label><button type="submit">Надіслати</button></form>',
    );
    const email = $('[type=email]');
    email.value = 'a.b_2+3-x@example.org';
    const spelled =
      'a, крапка, b, підкреслення, 2, плюс, 3, дефіс, x, равлик, e, x, a, m, p, l, e, крапка, o, r, g';
    voice.begin(email, true);
    expect(voice.handle('прочитай поле')).toBe(`Пошта: ${spelled}`);
    expect(voice.handle('закінчити введення')).toBe(
      `Записано: ${spelled}. Скажіть «натисни Надіслати» або натисніть Enter.`,
    );
    expect(email.value).toBe('a.b_2+3-x@example.org');
    expect(voice.field()).toBeNull();
  });

  it('presses a button by its number where the site tells the numbers', () => {
    show('<button class="a">Увійти</button><button class="b">Зареєструватися</button>');
    const pressed: string[] = [];
    main.addEventListener('click', (e) => pressed.push((e.target as Element).className));
    expect(voice.handle('два')).toBeNull();
    TestBed.inject(Narrator).set(true);
    expect(voice.handle('два')).toBe('Зареєструватися.');
    voice.handle('номер один');
    voice.handle('натисни 2');
    expect(pressed).toEqual(['b', 'a', 'b']);
    expect(voice.handle('шість')).toBeNull();
  });

  it('goes back the same way as the button and the key', () => {
    show(FORM);
    expect(voice.handle('назад')).toContain('Ви вже на головній сторінці');
    back.way.mockReturnValue({});
    voice.begin($<HTMLElement>('input') as TextField);
    expect(voice.handle('назад')).toBe('');
    expect(back.go).toHaveBeenCalledTimes(1);
    back.way.mockReturnValue(null);
  });

  it('opens a field by its name and says what is there', () => {
    show(FORM);
    $('input').value = 'Ключі';
    expect(voice.handle('поле назва')).toContain('Зараз там: Ключі');
    expect(voice.field()).toBe($('input'));
    voice.handle('поле адреса');
    expect($('input').value).toBe('Ключі поле адреса');
    voice.end();
    expect(voice.handle('поле адреса')).toContain('Є: Назва, Опис, Пошта.');
  });

  it('dictates into the focused search after an error and offers the actual result', () => {
    show(`<label>Назва <input></label>
      <label>Знайти річ <input type="search" data-thing-search></label>
      <label><input type="checkbox" data-class="cup"> Чашка</label>`);
    const search = $('input[type=search]');
    search.focus();
    expect(voice.handle('ввести в форму')).toContain('Знайти річ. Говоріть.');
    voice.handle('чашка');
    expect(voice.handle('закінчити введення')).toBe(
      'Чашка, не позначено. Скажіть «познач Чашка», щоб вибрати.',
    );
    expect(voice.handle('познач чашку')).toBe('Вибрано: Чашка.');
    expect($('[data-class=cup]').checked).toBe(true);
  });

  it('corrects: removes the last phrase, erases, goes back', () => {
    show(FORM);
    voice.handle('поле опис');
    voice.handle('перше речення');
    voice.handle('друге');
    expect(voice.handle('видали останнє')).toBe('Записано: Перше речення.');
    voice.handle('очисти');
    expect($<HTMLTextAreaElement>('textarea').value).toBe('');
    expect(voice.handle('прочитай')).toBe('Опис: порожньо');
    expect(voice.handle('назад')).toContain('Назва.');
  });

  it('understands a command said politely or in another form', () => {
    show(FORM);
    for (const said of ['будь ласка заповни форму', 'допоможи мені заповнити форму']) {
      expect([said, voice.handle(said)]).toEqual([said, expect.stringContaining('Назва.')]);
      voice.end();
    }
    for (const said of ['заповніть форму', 'заповнити форми', 'заповни фірму']) {
      expect(voice.handle(said)).toBeNull();
      expect([said, voice.insist(said)]).toEqual([said, expect.stringContaining('Назва.')]);
      voice.end();
    }
    expect(voice.insist('заповни профіль')).toBeNull();
    expect(voice.insist('наступна сторінка')).toBeNull();
  });

  it('says when not everything fits', () => {
    show(FORM);
    voice.handle('поле назва');
    expect(voice.handle('дуже довга назва мого датасету')).toContain('не більше символів, ніж 20');
    expect($('input').value).toBe('Дуже довга назва мог');
  });

  it('says what to do with a written address only once', () => {
    show('<label>Пошта <input type="email"></label>');
    voice.handle('ввести в форму');
    voice.handle('олена равлик джимейл крапка ком');
    const said = voice.handle('закінчити введення')!;
    expect(said.match(/скажіть «далі»/g)).toHaveLength(1);
  });

  it('says that a number was more or less than is possible', () => {
    show(
      '<label>Швидкість: 1 <input type="range" min="0.5" max="2" step="0.25" value="1"></label>',
    );
    voice.handle('поле швидкість');
    expect(voice.handle('120')).toBe('Записано: 2. Більше не можна.');
    expect(voice.handle('0')).toBe('Записано: 0.5. Менше не можна.');
    expect(voice.handle('2')).toBe('Записано: 2.');
  });

  it('tells the rules of a new password, and how to say it only the first time', () => {
    show(`<label>Новий пароль <input type="password" autocomplete="new-password" aria-describedby="r"></label>
      <p id="r">Щонайменше 8 символів</p>`);
    const first = voice.handle('поле пароль');
    expect(first).toContain('Щонайменше 8 символів.');
    expect(first).toContain('частинами');
    expect(voice.handle('ввести в форму')).toBe('Новий пароль. Говоріть.');
  });

  it('writes a dictated password and never says it unless asked to spell it', () => {
    show('<label>Пароль <input type="password"></label>');

    const asked = voice.handle('поле пароль')!;
    expect(asked).toContain('Говоріть частинами');
    const written = voice.handle("велика сонце море п'ять")!;

    expect($('input').value).toBe('Sontsemore5');
    expect(written).toBe('Символів у паролі: 11.');
    const answers = [voice.handle('прочитай'), voice.handle('готово')];
    expect(answers.join()).not.toContain('ontse');
    expect(voice.field()).toBeNull();
  });

  it('spells a password on request with its capital letters, and takes the last part back', () => {
    show('<label>Пароль <input type="password"></label>');
    voice.begin($('input'), true);
    voice.handle('велика літера а');
    voice.handle('два');
    expect($('input').value).toBe('A2');

    expect(voice.handle('прочитай по буквах')).toContain('велика');
    voice.handle('скасуй останнє');
    expect($('input').value).toBe('A');
    voice.handle('очисти');
    expect($('input').value).toBe('');
  });

  it('chooses an option of a list, a number and a yes or no', () => {
    show(`<label>Стан <select><option>Усі</option><option>Чернетка</option></select></label>
      <label>Гучність <input type="range" min="0" max="100" value="50"></label>
      <label>Згода <input type="checkbox"></label>`);
    const changed = vi.fn();
    $('select').addEventListener('change', changed);
    expect(voice.handle('заповни форму')).toContain('Можна вибрати: Усі, Чернетка.');
    expect(voice.handle('чернетку')).toBe('Вибрано: Чернетка.');
    expect($<HTMLSelectElement>('select').selectedIndex).toBe(1);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(voice.insist('готовий')).toContain('Немає варіанта');

    voice.handle('далі');
    expect(voice.insist('двісті')).toBe('Не розчув числа.');
    expect(voice.handle('150')).toBe('Записано: 100. Більше не можна.');

    expect(voice.handle('далі')).toContain('Згода: ні.');
    expect(voice.handle('так')).toContain('Згода');
    expect($('[type=checkbox]').checked).toBe(true);
    voice.handle('ні');
    expect($('[type=checkbox]').checked).toBe(false);
  });

  it('replaces a sum of money instead of adding words to it', () => {
    show('<label>Ціна за місяць <input inputmode="decimal" value="5,00"></label>');
    voice.handle('заповни форму');
    expect(voice.handle('7,50')).toBe('Записано: 7.5.');
    expect($('input').value).toBe('7.5');
    voice.handle('сім');
    expect($('input').value).toBe('7');
  });

  it('treats a group of buttons or boxes as one field', () => {
    show(`<fieldset><legend>Речі</legend><label><input type="checkbox"> Ключі</label>
        <label><input type="checkbox"> Чашка</label></fieldset>
      <fieldset><legend>Напрямок</legend><label><input type="radio" name="d"> сторони</label>
        <label><input type="radio" name="d"> годинник</label></fieldset>`);
    const boxes = main.querySelectorAll<HTMLInputElement>('input');
    expect(voice.handle('заповни форму')).toContain('Речі. Вибрано: нічого.');
    expect(voice.handle('чашку')).toBe('Вибрано: Чашка.');
    expect(boxes[1].checked).toBe(true);
    expect(voice.handle('далі')).toContain('Напрямок');
    voice.handle('годинник');
    expect(boxes[3].checked).toBe(true);
    voice.handle('готово');

    expect(voice.handle('познач ключі')).toBe('Вибрано: Ключі.');
    expect(voice.handle('зніми чашку')).toBe('Знято: Чашка.');
    expect([boxes[0].checked, boxes[1].checked]).toEqual([true, false]);
  });

  it('says that there is nothing to mark instead of an empty list', () => {
    show(FORM);
    expect(voice.handle('познач ключі')).toBe('На цій сторінці немає чого позначати.');
  });

  it('leaves a field for a button and lets others hear what the field cannot take', () => {
    show(`<form><label>Назва <input type="text"></label>
      <label>Гучність <input type="number"></label>
      <fieldset><legend>Речі</legend><label><input type="checkbox"> Ключі</label>
        <label><input type="checkbox"> Чашка</label></fieldset>
      <button type="button">Зберегти</button></form>`);
    const pressed = vi.fn();
    $('button').addEventListener('click', pressed);
    voice.handle('заповни форму');
    // Any words may be a text, except the name of a button of this page.
    expect(voice.takes('профіль')).toBe(true);
    expect(voice.takes('натисни дзвінок')).toBe(true);
    expect(voice.takes('натисни зберегти')).toBe(false);

    voice.handle('далі');
    expect(voice.takes('60')).toBe(true);
    expect(voice.takes('гучність шістдесят')).toBe(true);
    expect(voice.takes('поріг 70')).toBe(false);
    expect(voice.handle('поріг 70')).toBeNull();

    voice.handle('далі');
    expect(voice.takes('чашку')).toBe(true);
    expect(voice.takes('профіль')).toBe(false);
    expect(voice.handle('профіль')).toBeNull();
    expect(voice.insist('профіль')).toContain('Немає варіанта');
    expect(voice.handle('познач ключі')).toBe('Вибрано: Ключі.');
    expect(voice.field()).not.toBeNull();
    expect(voice.handle('натисни зберегти')).toBe('Зберегти.');
    expect(pressed).toHaveBeenCalledTimes(1);
    expect(voice.field()).toBeNull();
    expect(voice.takes('чашку')).toBe(false);
    expect(voice.insist('чашку')).toBeNull();
  });

  it('presses a button by its name and asks for a number when there are several', () => {
    show(`<button class="a">Видалити фото</button><button class="b">Видалити фото</button>
      <button aria-disabled="true">Зібрати пакет</button>`);
    const pressed: string[] = [];
    main.addEventListener('click', (e) => pressed.push((e.target as Element).className));
    expect(voice.handle('натисни видалити')).toContain('1: Видалити фото, 2: Видалити фото');
    expect(voice.handle('друге')).toBe('Видалити фото.');
    expect(pressed).toEqual(['b']);
    expect(voice.handle('друге')).toBeNull();
    expect(voice.handle('натисни зібрати пакет')).toContain('недоступно');
    expect(voice.handle('натисни продати')).toContain('Немає кнопки');
    expect(pressed).toEqual(['b']);
  });

  it('asks before it presses a button whose name was said only in part', () => {
    show(`<button class="delete">Видалити модель назавжди</button><button class="packs">Зібрати пакет</button>
      <a class="link" href="#guide">Відкрити довідник</a>`);
    const pressed: string[] = [];
    main.addEventListener('click', (e) => pressed.push((e.target as Element).className));
    expect(voice.handle('натисни видалити')).toContain('«Видалити модель назавжди»');
    expect(pressed).toEqual([]);
    expect(voice.handle('ні')).toBeNull();
    expect(voice.handle('так')).toBeNull();
    expect(pressed).toEqual([]);

    expect(voice.handle('натисни видалити модель модель')).toContain('Скажіть «так»');
    expect(voice.waiting).toBe(true);
    expect(voice.handle('ні, один')).toBeNull();
    expect(voice.waiting).toBe(false);
    expect(pressed).toEqual([]);

    voice.handle('натисни видалити');
    expect(voice.handle('так')).toBe('Видалити модель назавжди.');
    // Another ending is the same name, and a link only opens a page.
    voice.handle('натисни зібрати пакети');
    voice.handle('натисни довідник');
    expect(pressed).toEqual(['delete', 'packs', 'link']);
  });

  it('asks before it presses a button that cannot be taken back, however it was chosen', () => {
    show(`<button class="pay" data-voice-confirm>Оплатити</button>
      <button class="publish" data-voice-confirm>Опублікувати модель</button>
      <button class="draft">Опублікувати пізніше</button>`);
    const pressed: string[] = [];
    main.addEventListener('click', (e) => pressed.push((e.target as Element).className));
    expect(voice.handle('натисни оплатити')).toBe(
      'Натиснути «Оплатити»? Скажіть «так», і я це зроблю.',
    );
    expect(voice.waiting).toBe(true);
    expect(voice.handle('ні')).toBe('Скасовано.');
    expect(voice.handle('так')).toBeNull();
    expect(pressed).toEqual([]);

    // These answer a check box, not a question about money.
    for (const other of ['познач', 'увімкни']) {
      voice.handle('натисни оплатити');
      voice.handle(other);
      expect(voice.waiting).toBe(false);
      voice.handle('так');
    }
    expect(pressed).toEqual([]);

    voice.handle('натисни опублікувати');
    expect(voice.handle('перше')).toContain('Натиснути «Опублікувати модель»?');
    expect(pressed).toEqual([]);
    voice.handle('так');
    voice.handle('натисни оплатити');
    voice.handle('так');
    expect(pressed).toEqual(['publish', 'pay']);
  });

  it('repeats a stopped deletion warning only on request and still requires a new answer', () => {
    show(`<h1>Гаманець</h1><p id="warning">Фото зникнуть назавжди.</p>
      <button data-voice-confirm aria-describedby="warning">Видалити</button>`);
    const pressed = vi.fn();
    $('button').addEventListener('click', pressed);
    const warning = voice.handle('натисни видалити');
    expect(warning).toContain('Гаманець. Фото зникнуть назавжди.');
    voice.stopQuestion();
    expect(voice.waiting).toBe(false);
    expect(voice.repeatQuestion()).toBe(warning);
    expect(pressed).not.toHaveBeenCalled();
    expect(voice.handle('ні')).toBe('Скасовано.');
    expect(pressed).not.toHaveBeenCalled();
    voice.handle('натисни видалити');
    voice.stopQuestion();
    $('button').remove();
    expect(voice.repeatQuestion()).toBeNull();
  });

  it('drops its question when dictation starts, ends or the button is gone', () => {
    const page = '<label>Назва <input></label><button>Видалити фото</button>';
    for (const change of [
      () => voice.begin($<HTMLElement>('input') as TextField, true),
      () => voice.end(),
      () => $('button').remove(),
    ]) {
      show(page);
      const pressed = vi.fn();
      $('button').addEventListener('click', pressed);
      expect(voice.handle('натисни видалити')).toContain('«Видалити фото»');
      change();
      voice.handle('так');
      expect(pressed).not.toHaveBeenCalled();
      expect(voice.waiting).toBe(false);
      voice.end();
    }
  });

  it('asks which one to mark when several fit, also while a number is dictated', () => {
    show(`<label>Гучність <input type="number"></label>
      <label><input type="checkbox"> Ключі від дому</label>
      <label><input type="checkbox"> Ключі від машини</label>`);
    const boxes = main.querySelectorAll<HTMLInputElement>('[type=checkbox]');
    voice.handle('поле гучність');
    expect(voice.handle('познач ключі')).toContain('1: Ключі від дому, 2: Ключі від машини');
    expect([boxes[0].checked, boxes[1].checked]).toEqual([false, false]);
    expect(voice.handle('друге')).toBe('Вибрано: Ключі від машини.');
    expect($<HTMLInputElement>('[type=number]').value).toBe('');
    expect([boxes[0].checked, boxes[1].checked]).toEqual([false, true]);
  });

  it('presses the button of the page rather than a link of the menu with the same name', () => {
    show('<button>Увійти</button>');
    const menu = document.createElement('nav');
    menu.innerHTML = '<a href="#login">Увійти</a><a href="#home">Головна</a>';
    document.body.prepend(menu);
    const pressed: string[] = [];
    const log = (e: Event) => pressed.push((e.target as Element).tagName);
    document.addEventListener('click', log);
    expect(voice.handle('натисни увійти')).toBe('Увійти.');
    expect(voice.handle('натисни головна')).toBe('Головна.');
    expect(pressed).toEqual(['BUTTON', 'A']);
    document.removeEventListener('click', log);
    menu.remove();
  });

  it('works only with the dialog while one is open', () => {
    show(`<button>Так</button><div role="alertdialog"><button class="in">Скасувати</button></div>`);
    expect(voice.handle('натисни так')).toContain('Немає кнопки');
    expect(voice.handle('натисни скасувати')).toBe('Скасувати.');
  });

  it('tells that a browser opens files only from the keyboard', () => {
    show('<button>Додати фото</button><input type="file" hidden>');
    const picker = vi.spyOn($('input'), 'click');
    $('button').addEventListener('click', () => $('input').click());
    expect(voice.handle('натисни додати фото')).toContain('Натисніть Enter');
    expect(picker).toHaveBeenCalled();
    expect(document.activeElement).toBe($('button'));
  });

  it('tells where the person is and what is there', () => {
    document.title = 'Пакети — SensePath';
    show(FORM);
    expect(voice.handle('де я')).toBe('Сторінка: Пакети.');
    const here = voice.handle('що тут є');
    expect(here).toContain('Поля: Назва, Опис, Пошта.');
    expect(here).toContain('Кнопки й посилання: Зберегти.');
  });

  it('goes on in the field the person moved to with the keyboard', () => {
    show(FORM);
    voice.begin($<HTMLElement>('input') as TextField, true);
    $('textarea').focus();
    voice.handle('текст');
    expect($('input').value).toBe('');
    expect($<HTMLTextAreaElement>('textarea').value).toBe('Текст');
  });

  it('does not double the punctuation and the value of a label', () => {
    show(`<label>Що сталося? <textarea></textarea></label>
      <label>Гучність: 50% <input type="range" value="50" aria-valuetext="50%"></label>`);
    expect(voice.handle('заповни форму')).toContain('Що сталося? Говоріть.');
    voice.handle('як увімкнути знак питання');
    expect(voice.handle('прочитай')).toBe('Що сталося? Як увімкнути?');
    expect(voice.handle('далі')).toMatch(/^Гучність: 50%\. Скажіть число\./);
  });

  it('forgets a field that is no longer on the page', () => {
    show(FORM);
    voice.handle('поле назва');
    show('');
    expect(voice.handle('датасети')).toBeNull();
    expect(voice.field()).toBeNull();
  });

  it('does not add a command about single letters to a password', () => {
    show('<label>Пароль <input type="password"></label>');
    voice.begin($('input'), true);
    voice.handle('сонце');

    const answer = voice.handle('заміни першу літеру с на з');

    expect($('input').value).toBe('sontse');
    expect(answer).toContain('не замінюються');
  });

  it('does not add an answer to the address', () => {
    show('<label>Пошта <input type="email"></label>');
    const input = $('input');
    voice.begin(input, true);
    voice.handle('іван равлик');

    for (const answer of ['ні', 'так']) {
      expect(voice.handle(answer)).toContain('не частина адреси');
    }
    expect(input.value).toBe('ivan@');
  });

  it('removes a whole word and replaces only a whole word', () => {
    show('<label>Опис <textarea></textarea></label>');
    const input = $<HTMLTextAreaElement>('textarea');
    input.value = 'Кімната і кім, потім дім.';
    voice.begin(input, true);

    voice.handle('заміни слово кім на чим');
    expect(input.value).toBe('Кімната і чим, потім дім.');
    voice.handle('видали останнє слово');
    expect(input.value).toBe('Кімната і чим, потім.');
    voice.handle('видали друге слово');
    expect(input.value).toBe('Кімната чим, потім.');
  });

  it('takes a bare yes or no for the answer with which a button begins', () => {
    show('<button id="yes">Так, увійти</button><button id="no">Ні, зареєструватися</button>');
    TestBed.inject(Narrator).set(true);
    const pressed: string[] = [];
    document.addEventListener('click', (e) => pressed.push((e.target as Element).id));
    voice.handle('так');
    voice.handle('ні');
    expect(pressed).toEqual(['yes', 'no']);
  });

  it('asks no second time when the button itself is the answer to a warning', () => {
    TestBed.inject(Narrator).set(true);
    const pressed = vi.fn();
    for (const said of ['так', 'так видалити', 'натисни так видалити']) {
      show(`<p id="w">Це назавжди.</p>
        <button data-voice-confirm aria-describedby="w">Так, видалити</button><button>Ні, залишити</button>`);
      $('button').addEventListener('click', pressed);
      expect(voice.handle(said)).toBe('Так, видалити.');
    }
    expect(pressed).toHaveBeenCalledTimes(3);
    // Only a part of the name is not an answer.
    expect(voice.handle('натисни видалити')).toContain('Скажіть «так»');
    voice.handle('ні');
    expect(pressed).toHaveBeenCalledTimes(3);
  });

  it.each(['так', 'натисни так видалити назавжди'])(
    'warns again after «%s» when the person was away since the warning',
    (said) => {
      TestBed.inject(Narrator).set(true);
      const pressed = vi.fn();
      show(`<h1>Видалити «Дім»?</h1><p id="w">Це назавжди.</p>
        <button data-voice-confirm aria-describedby="w">Так, видалити назавжди</button>`);
      $('button').addEventListener('click', pressed);
      voice.interrupt();
      expect(voice.handle(said)).toContain('Це назавжди.');
      expect(pressed).not.toHaveBeenCalled();
      voice.handle('так');
      expect(pressed).toHaveBeenCalledOnce();
    },
  );

  it('finds the button of the open page in the words that also name the page', () => {
    show(
      '<button data-voice-confirm>Оплатити 15,00 USD</button><button>Скасувати підписку</button>',
    );
    expect(voice.pressHere('підписка')).toBeNull();
    expect(voice.pressHere('оплатити підписку')).toContain('Натиснути «Оплатити 15,00 USD»?');
    expect(voice.suggestHere('оплатити')).toContain('Натиснути «Оплатити 15,00 USD»?');
    expect(voice.suggestHere('опл')).toBeNull();
  });

  it('writes the sign of an address also when it is called a dog, and tells how to say it', () => {
    show('<label>Пошта <input type="email"></label>');
    expect(voice.begin($('input'), true)).toContain('«равлик» або «собака»');
    voice.handle('іван собака приклад крапка тест');
    expect($('input').value).toBe('ivan@pryklad.test');
  });

  it('spells the address when the command was heard not quite right', () => {
    show('<label>Пошта <input type="email"></label>');
    voice.begin($('input'), true);
    voice.handle('іван равлик приклад крапка тест');
    expect(voice.handle('Прощай по буклах.')).toContain('равлик');
    expect($('input').value).toBe('ivan@pryklad.test');
  });

  it('asks about a button whose name was heard not quite right', () => {
    show('<button>Завантажити конфігурацію</button><button>Від’єднати пристрій</button>');
    const pressed = vi.fn();
    $('button').addEventListener('click', pressed);

    expect(voice.handle('натисни замонтажити конфігурацію')).toContain(
      '«Завантажити конфігурацію»',
    );
    expect(pressed).not.toHaveBeenCalled();
    voice.handle('натисни так');
    expect(pressed).toHaveBeenCalledOnce();
    expect(voice.handle('натисни сонце')).toContain('Немає кнопки');
  });

  it('names the buttons when the person did not say which one, or the number is not there', () => {
    show('<button>Зберегти</button>');
    TestBed.inject(Narrator).set(true);
    expect(voice.handle('натисни')).toContain('Кнопки й посилання: Зберегти.');
    expect(voice.handle('номер вісім')).toContain('Немає кнопки «номер вісім»');
    expect(voice.handle('номер моєї картки')).toBeNull();
  });

  it('presses a button by a number written as «No 2»', () => {
    show('<button>Перша</button><button>Друга</button>');
    TestBed.inject(Narrator).set(true);
    const pressed = vi.fn();
    main.querySelectorAll('button')[1].addEventListener('click', pressed);
    voice.handle('No2');
    voice.handle('натисни No 2');
    expect(pressed).toHaveBeenCalledTimes(2);
  });

  it('does not write «ввести в форму» said again into the form', () => {
    show('<label>Назва <input></label>');
    voice.handle('ввести в форму');
    voice.handle('ключі');
    expect(voice.handle('ввести в форму')).toContain('Ключі');
    expect($('input').value).toBe('Ключі');
  });

  it('unticks a box when «зніми» is heard as «зміни»', () => {
    show('<label><input type="checkbox" checked> Додати запис мого голосу</label>');
    voice.handle('зміни додати запис мого голосу');
    expect($('input').checked).toBe(false);
  });

  it('knows a command among the words of a dictation', () => {
    show('<label>Назва <input></label><button>Зберегти назву</button>');
    voice.handle('ввести в форму');
    expect(voice.isCommandHere('закінчити введення')).toBe(true);
    expect(voice.isCommandHere('натисни зберегти назви')).toBe(true);
    expect(voice.isCommandHere('натисни на дзвінок')).toBe(false);
  });

  it('takes the name of a button for an answer where the site reads itself', () => {
    show('<button>Так</button><button>Ні</button>');
    const pressed = vi.fn();
    $('button').addEventListener('click', pressed);
    expect(voice.handle('так')).toBeNull();
    TestBed.inject(Narrator).set(true);
    voice.handle('Так.');
    expect(pressed).toHaveBeenCalledOnce();
    expect(voice.handle('так собі')).toBeNull();
  });

  it('closes a window on «назад» instead of leaving the page under it', () => {
    back.closeWindow.mockReturnValueOnce(true);
    expect(voice.handle('назад')).toBe('Вікно закрито.');
    expect(back.go).not.toHaveBeenCalled();
  });

  it('chooses a number in a list by its word', () => {
    show('<label>Скільки місяців <select><option>1</option><option>3</option></select></label>');
    voice.handle('ввести в форму');
    expect(voice.takes('три')).toBe(true);
    expect(voice.handle('три')).toContain('3');
    expect($<HTMLSelectElement & HTMLInputElement>('select').value).toBe('3');
    voice.handle('ввести в форму');
    voice.handle('один місяць');
    expect($<HTMLSelectElement & HTMLInputElement>('select').value).toBe('1');
  });

  it('offers the button that is named while a list is open', () => {
    show(`<label>Скільки місяців <select><option>1</option><option>3</option></select></label>
      <button>Оплатити 5,00 USD</button>`);
    voice.handle('ввести в форму');
    expect(voice.insist('десять')).toContain('Немає варіанта');
    expect(voice.insist('оплатити')).toContain('Оплатити 5,00 USD');
  });

  it('chooses one of several by the beginning of its name, and says so', () => {
    show(`<fieldset><legend>Як читати</legend>
      <label><input type="radio" name="r" checked> Детально, з поясненнями</label>
      <label><input type="radio" name="r" id="b"> Стисло, без вступних пояснень</label></fieldset>
      <label><input type="checkbox" id="c"> Показати всі</label>`);
    expect(voice.insist('стисло')).toBe('Вибрано: Стисло, без вступних пояснень.');
    expect($('#b').checked).toBe(true);
    TestBed.inject(Narrator).set(true);
    expect(voice.handle('номер три')).toBe('Вибрано: Показати всі.');
  });

  it('chooses in the only list of a page without opening it first', () => {
    const list = `<label>Мова пристрою <select><option>українська</option>
      <option>англійська</option></select></label>`;
    show(list);
    expect(voice.insist('англійська')).toBe('Вибрано: англійська.');
    expect($('select').value).toBe('англійська');
    show(`${list}<label>Назва <input></label>`);
    expect(voice.insist('українська')).toBeNull();
  });

  it('presses a button by its name without what only tells about it', () => {
    show('<button>Показати ще, лишилося: 8</button><button>Оплатити 5,00 USD</button>');
    const pressed = vi.fn();
    $('button').addEventListener('click', pressed);
    TestBed.inject(Narrator).set(true);
    voice.handle('показати ще');
    expect(pressed).toHaveBeenCalledOnce();
    expect(voice.handle('оплатити 5')).toBeNull();
  });

  it('takes «скасувати» for the way out of a window or a button', () => {
    back.closeWindow.mockReturnValueOnce(true);
    expect(voice.insist('скасувати')).toBe('Вікно закрито.');
    show('<button>Скасувати незавершену оплату</button>');
    expect(voice.insist('скасувати')).toContain('Скасувати незавершену оплату');
    show('<p></p>');
    expect(voice.insist('скасувати')).toBe('Тут нічого скасовувати. Щоб вийти, скажіть «назад».');
    expect(back.go).not.toHaveBeenCalled();
  });

  it('tells what can be chosen when nothing leads further by itself', () => {
    show('<button>Речі вдома</button><button>Весь дім</button>');
    TestBed.inject(Narrator).set(true);
    expect(voice.handle('далі') ?? voice.insist('далі')).toContain('Речі вдома, Весь дім');
  });

  it('knows a button by its words when one is left out, and asks', () => {
    show('<button>Переглянути або прибрати речі</button><button>Додати річ</button>');
    expect(voice.suggestHere('переглянути речі')).toContain('Переглянути або прибрати речі');
    expect(voice.suggestHere('прибрати')).toBeNull();
  });

  it('writes a share said in percent', () => {
    show('<label>Поріг: 50% <input type="range" min="0.3" max="0.95" step="0.05"></label>');
    expect(voice.handle('поле поріг')).not.toContain('0.5');
    expect(voice.handle('70')).toBe('Записано: 70%.');
    expect($('input').value).toBe('0.7');
    // One percent, as on the settings page, and not the whole.
    voice.handle('1');
    expect(Number($('input').value)).toBeLessThan(0.7);
  });

  it('presses «Показати ще» without the rest of its name', () => {
    show('<button>Показати ще, лишилося: 8</button>');
    const pressed = vi.fn();
    $('button').addEventListener('click', pressed);
    voice.handle('натисни показати ще');
    expect(pressed).toHaveBeenCalledOnce();
  });

  it('names the button that uses the only field of a form', () => {
    show('<form><label>Річ <input></label><button type="submit">Перевірити</button></form>');
    voice.handle('ввести в форму');
    voice.handle('ключі');
    expect(voice.handle('готово')).toContain('«натисни Перевірити»');
  });

  it('takes «так» and «ні» for the answer to the question in a window', () => {
    TestBed.inject(Narrator).set(true);
    const ask = () => {
      show(
        '<div role="alertdialog"><button class="refuse">Скасувати</button><button class="accept">Заблокувати</button></div>',
      );
      const pressed: string[] = [];
      document
        .querySelectorAll('button')
        .forEach((b) => b.addEventListener('click', () => pressed.push(b.textContent)));
      return pressed;
    };
    let pressed = ask();
    voice.handle('Так.');
    expect(pressed).toEqual(['Заблокувати']);
    pressed = ask();
    voice.handle('ні');
    expect(pressed).toEqual(['Скасувати']);
  });

  it('clears the only field from the button under it', () => {
    show('<label>Річ <input value="ключі"></label><button>Перевірити</button>');
    $('button').focus();
    expect(voice.handle('очисти поле')).toBe('Поле порожнє.');
    expect($('input').value).toBe('');
    show('<label>А <input value="1"></label><label>Б <input value="2"></label>');
    expect(voice.handle('очисти поле')).toBeNull();
  });

  describe('before dictation', () => {
    const say = (input: HTMLElement) => voice.begin(input as TextField);
    beforeEach(() => sessionStorage.removeItem('sensepath.dictationGuide'));
    afterEach(() => sessionStorage.removeItem('sensepath.dictationGuide'));

    it('tells all that can be said about a field once in a visit, then only one sentence', () => {
      show(
        '<form><label>Назва <input></label><label>Опис <textarea></textarea></label><button type="submit" data-next>Далі</button></form>',
      );
      const first = say($('input'));
      const order = [
        'Назва.',
        '«ввести в форму»',
        '«закінчити введення»',
        '«прочитай по буквах»',
        '«видали останнє»',
        '«очистити»',
        '«заміни першу літеру о на а»',
        '«далі»',
        '«допомога»',
      ].map((words) => first.indexOf(words));
      expect(order).not.toContain(-1);
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(first).not.toContain('равлик');
      expect(say($<HTMLTextAreaElement>('textarea'))).toBe(
        'Опис. Щоб диктувати, скажіть «ввести в форму», або пишіть на клавіатурі. Щоб перейти далі, натисніть Enter.',
      );
    });

    it('tells how to say the signs of an address, and keeps what is in the field', () => {
      show('<label>Пошта <input type="email"></label>');
      expect(say($('input'))).toContain('«равлик»');
      sessionStorage.removeItem('sensepath.dictationGuide');
      show('<label>Назва <input value="Дім"></label>');
      const said = say($('input'));
      expect(said).toMatch(/^Назва: Дім\. Якщо все правильно/);
      expect(said).toContain('«прочитай по буквах»');
      expect(said.match(/скажіть «далі»/g)).toHaveLength(1);
    });

    it('repeats it on «допомога», also while the person writes', () => {
      show('<label>Назва <input></label>');
      say($('input'));
      expect(voice.takes('допомога')).toBe(true);
      expect(voice.handle('допомога')).toContain('«прочитай по буквах»');
      voice.handle('ввести в форму');
      expect(voice.handle('допомога')).toContain('«прочитай по буквах»');
      expect($('input').value).toBe('');
      show('<label>Стан <select><option>А</option><option>Б</option></select></label>');
      voice.handle('заповни форму');
      expect(voice.takes('допомога')).toBe(false);
    });

    it('helps in the field where the person is, and nowhere else', () => {
      show('<label>Назва <input></label><button>Далі</button>');
      expect(voice.help()).toBeNull();
      $('input').focus();
      expect(voice.help()).toContain('«прочитай по буквах»');
    });

    it('says that a password needs the command first, and then how to say it', () => {
      show('<label>Пароль <input type="password"></label>');
      const asked = say($('input'));
      expect(asked).toContain('на клавіатурі');
      expect(asked).toContain('«ввести в форму»');
      expect(asked).not.toContain('частинами');
      expect(voice.handle('допомога')).toContain('«ввести в форму»');
      expect(voice.handle('ввести в форму')).toContain('частинами');
    });
  });

  it.each([
    'очисти будь ласка',
    'видали все',
    'зітри все',
    'прибери останнє',
    'я закінчив',
    'все готово',
    'давай далі',
    'ну далі',
    'далі будь ласка',
    'продовжити',
    'готово далі',
    'що я сказав',
    'прочитай по літерам',
    'пиши',
    'записуй',
  ])('takes «%s» for a command and writes nothing', (said) => {
    show(FORM);
    voice.handle('поле назва');
    voice.handle('сумка');
    voice.handle(said);
    expect($('input').value).toMatch(/^(Сумка)?$/);
  });

  it('starts to write when the person says so in other words', () => {
    for (const said of ['давай писати', 'диктую', 'записуй', 'ввести назву']) {
      show(FORM);
      voice.handle(said);
      expect([said, voice.field()]).toEqual([said, $('input')]);
      voice.end();
    }
    expect(voice.handle('пиши в підтримку')).toBeNull();
  });

  it('presses the main button with «далі» after the last filled field, unless it cannot be taken back', () => {
    const pressed = vi.fn((e: Event) => e.preventDefault());
    for (const [attribute, times] of [
      ['', 1],
      ['data-voice-confirm', 0],
    ] as const) {
      pressed.mockClear();
      show(
        `<form><label>Річ <input value="чашка"></label><button type="submit" ${attribute}>Додати</button></form>`,
      );
      $('form').addEventListener('submit', pressed);
      voice.begin($('input'));
      const said = voice.handle('далі');
      expect(pressed).toHaveBeenCalledTimes(times);
      if (times) expect(said).toBe('');
      else expect(said).toContain('назву кнопки: «Додати»');
    }
    show('<form><label>Річ <input></label><button type="submit">Додати</button></form>');
    voice.begin($('input'));
    expect(voice.handle('далі')).toContain('назву кнопки: «Додати»');
  });

  it('puts no colon after a question', () => {
    show('<label>Що сталося? <textarea>мовчить</textarea></label>');
    const field = $<HTMLTextAreaElement>('textarea');
    expect(voice.begin(field)).toMatch(/^Що сталося\? мовчить\./);
    expect(voice.handle('прочитай')).toBe('Що сталося? мовчить');
  });

  describe('choosing where the site reads itself', () => {
    const pressed = vi.fn();
    beforeEach(() => {
      pressed.mockClear();
      TestBed.inject(Narrator).set(true);
      show('<button id="a">Речі вдома</button><button id="b">Весь дім</button>');
      main.querySelectorAll('button').forEach((b) => (b.onclick = () => pressed(b.id)));
    });

    it.each([
      ['речі в дома', 'a'],
      ['речей вдома', 'a'],
      ['перша кнопка', 'a'],
      ['давай першу', 'a'],
      ['беру перший', 'a'],
      ['оце перше', 'a'],
      ['вибери речі вдома', 'a'],
      ['кнопка номер два', 'b'],
      ['другий варіант', 'b'],
      ['варіант два', 'b'],
      ['другу', 'b'],
    ])('presses the button for «%s»', (said, id) => {
      voice.handle(said);
      expect(pressed.mock.calls).toEqual([[id]]);
    });

    it('never offers to delete what the person wants to save', () => {
      show('<button id="s">Зберегти</button><button id="d">Видалити конфігурацію</button>');
      const save = vi.fn();
      $('#s').addEventListener('click', save);
      expect(voice.handle('зберегти конфігурацію') ?? '').not.toContain('Видалити');
      voice.handle('стоп');
      voice.handle('натисни зберегти конфігурацію');
      expect(save).toHaveBeenCalled();
    });

    it.each(['речі дома', 'увесь дім'])('asks about «%s»', (said) => {
      expect(voice.handle(said)).toContain('Ця кнопка називається');
      expect(pressed).not.toHaveBeenCalled();
    });

    it('leaves what is like none of them to others', () => {
      expect(voice.handle('яка погода')).toBeNull();
    });
  });

  it('takes «номер два» for a button while an address is dictated', () => {
    TestBed.inject(Narrator).set(true);
    show('<label>Пошта <input type="email"></label><button>Далі</button><button>Назад</button>');
    voice.begin($('input'), true);
    voice.handle('номер два');
    expect($('input').value).toBe('');
  });
});
