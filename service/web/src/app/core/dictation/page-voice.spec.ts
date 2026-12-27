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
  const back = { way: vi.fn<() => object | null>(() => null), go: vi.fn() };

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
    back.go.mockClear();
    voice = TestBed.inject(PageVoice);
    main = document.createElement('main');
    main.id = 'main-content';
    document.body.append(main);
  });

  afterEach(() => main.remove());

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

    expect(voice.handle('далі')).toBe('Пошта. Говоріть.');
    expect(voice.handle('олена равлик джимейл крапка ком')).toBe('');
    expect(voice.handle('прочитай по буквах')).toBe(
      'o, l, e, n, a, равлик, g, m, a, i, l, крапка, c, o, m',
    );

    expect(voice.handle('далі')).toContain('«натисни Зберегти»');
    expect(document.activeElement).toBe($('button'));
    expect(voice.field()).toBeNull();
  });

  it('is silent while the person dictates, reads it once at the end and explains only once', () => {
    show(FORM);
    voice.handle('ввести в форму');
    expect(['мої ключі', 'від дому'].map((said) => voice.handle(said))).toEqual(['', '']);
    expect(voice.handle('закінчити введення')).toMatch(
      /^Записано: Мої ключі від дому\. Щоб виправити, скажіть «очистити»/,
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
    expect(voice.handle('очистити')).toBe('Поле порожнє.');
    voice.handle('ввести в форму');
    expect(voice.field()).toBe($('input'));
    voice.handle('сумка');
    expect(voice.handle('закінчити введення')).toBe('Записано: Сумка.');
  });

  it('asks about the field of a new screen and waits for the wish to write', () => {
    show(FORM);
    expect(voice.begin($<HTMLElement>('input') as TextField)).toBe(
      'Назва. Скажіть «ввести в форму» і диктуйте або напишіть на клавіатурі.',
    );
    expect(voice.field()).toBeNull();
    expect(voice.handle('мої ключі')).toBeNull();
    expect($('input').value).toBe('');
    expect(voice.begin($<HTMLElement>('input') as TextField, true)).toContain('Говоріть.');
    voice.handle('ключі');
    expect(voice.begin($<HTMLElement>('input') as TextField)).toContain('Назва: Ключі. Щоб лишити');
    expect(voice.handle('далі')).toContain('Опис. Скажіть «ввести в форму»');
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
    expect(voice.handle('заміни першу літеру і на ігрек')).toBe('Записано: yaryk@gmail.com.');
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
    expect(voice.handle('назад')).toContain('назад іти нікуди');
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

  it('never writes or repeats a password', () => {
    show('<label>Пароль <input type="password" value="Secret1"></label>');
    expect(voice.handle('поле пароль')).toContain('на клавіатурі');
    const answers = ['мій пароль', 'прочитай', 'по літерах'].map((said) => voice.handle(said));
    expect($('input').value).toBe('Secret1');
    expect(answers.join()).not.toContain('Secret1');
    expect(answers.join()).not.toContain('S, e');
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
    expect(voice.handle('150')).toBe('Записано: 100.');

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
    expect(voice.handle('ні')).toBeNull();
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
    expect(voice.handle('де я')).toBe('Сторінка: Пакети — SensePath.');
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
    expect(voice.handle('прочитай')).toBe('Що сталося?: Як увімкнути?');
    expect(voice.handle('далі')).toMatch(/^Гучність: 50%\. Скажіть число\./);
  });

  it('forgets a field that is no longer on the page', () => {
    show(FORM);
    voice.handle('поле назва');
    show('');
    expect(voice.handle('датасети')).toBeNull();
    expect(voice.field()).toBeNull();
  });
});
