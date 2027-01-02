import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { FakeSpeech } from '../../../testing/speech';
import { translocoTesting } from '../../../testing/i18n';
import { SPEECH_OUTPUT } from '../voice/speech';
import { Screen } from '../screens/screen';
import { Narrator } from './narrator';
import { PageNarrator } from './page-narrator';

@Component({ template: '' })
class EmptyPage {}

describe('PageNarrator', () => {
  let speech: FakeSpeech;
  let page: HTMLElement;

  async function show(html: string): Promise<void> {
    page.innerHTML = `<nav aria-label="Меню"><a href="/x">Датасети</a></nav><main id="main-content" tabindex="-1">${html}</main>`;
    await settled();
    speech.said = [];
  }

  const settled = () => new Promise((r) => setTimeout(r, 90));
  const $ = <T extends HTMLElement>(selector: string) => page.querySelector<T>(selector)!;

  async function said(action: () => void): Promise<string[]> {
    speech.said = [];
    action();
    await settled();
    return speech.said;
  }

  const press = (key: string) =>
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key, altKey: true, bubbles: true }),
    );

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('sensepath.narration', 'on');
    speech = new FakeSpeech();
    speech.instant = true;
    page = document.createElement('div');
    document.body.append(page);
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        provideRouter([
          { path: '', component: EmptyPage },
          { path: 'other', component: EmptyPage },
        ]),
        { provide: SPEECH_OUTPUT, useValue: speech },
      ],
    });
    TestBed.inject(PageNarrator);
    TestBed.tick();
  });

  afterEach(() => {
    TestBed.inject(Narrator).turnOff();
    TestBed.tick();
    page.remove();
  });

  it('says the name, the kind, the state and the hint of what gets the focus', async () => {
    await show(`
      <button aria-describedby="h">Додати фото</button><span id="h">До 15 МБ</span>
      <label><input type="checkbox" checked> Ключі</label>
      <label>Пошта <input type="email" value="a@b.co" required aria-invalid="true"></label>
      <label>Мова <select><option>українська</option><option>англійська</option></select></label>`);
    expect(await said(() => $('button').focus())).toEqual(['Кнопка «Додати фото». До 15 МБ.']);
    expect(await said(() => $('[type=checkbox]').focus())).toEqual([
      'Ключі, прапорець, позначено.',
    ]);
    expect(await said(() => $('[type=email]').focus())).toEqual([
      "Пошта, поле, a@b.co, обов'язкове, є помилка.",
    ]);
    expect(await said(() => $('select').focus())).toEqual(['Мова, список, українська.']);
  });

  it('reads a paragraph that gets the focus, and a status only once', async () => {
    await show(`<p class="sent" tabindex="-1">Лист іде на <b>вашу</b> пошту.</p>
      <p role="status" tabindex="-1"></p>`);
    expect(await said(() => $('.sent').focus())).toEqual(['Лист іде на вашу пошту.']);
    const status = $('[role=status]');
    expect(
      await said(() => {
        status.textContent = 'Прибрано.';
        status.focus();
      }),
    ).toEqual(['Прибрано.']);
  });

  it('says a second message after the first one, not over it', async () => {
    await show('<p role="alert"></p><p role="alert"></p>');
    const [first, second] = page.querySelectorAll('p');
    speech.instant = false;

    expect(await said(() => (first.textContent = 'Файл завеликий.'))).toEqual(['Файл завеликий.']);
    expect(await said(() => (second.textContent = 'Немає мережі.'))).toEqual([]);

    speech.done();
    await settled();
    expect(speech.said).toEqual(['Немає мережі.']);
  });

  it('says whether a question or a section is open, and again when it changes', async () => {
    await show(`<button aria-expanded="false">Як додати річ</button>
      <details><summary>Перейменувати</summary>Текст</details>`);
    expect(await said(() => $('button').focus())).toEqual(['Кнопка «Як додати річ», згорнуто.']);
    expect(await said(() => $('button').setAttribute('aria-expanded', 'true'))).toEqual([
      'розгорнуто.',
    ]);
    expect((await said(() => $('summary').focus())).join(' ')).toContain('згорнуто');
    expect(await said(() => $<HTMLDetailsElement>('details').setAttribute('open', ''))).toEqual([
      'розгорнуто.',
    ]);
  });

  it('says that a letter of an address has been erased', async () => {
    await show('<input type="email" aria-label="Пошта" value="ab">');
    $('input').focus();
    await settled();

    expect(
      await said(() =>
        $('input').dispatchEvent(
          new InputEvent('input', { inputType: 'deleteContentBackward', bubbles: true }),
        ),
      ),
    ).toEqual(['видалено']);
  });

  it('names a group once, on the way in', async () => {
    await show(`<fieldset><legend>Напрямок</legend>
      <label><input type="radio" name="d" checked> сторони</label>
      <label><input type="radio" name="d"> годинник</label></fieldset>`);
    const [first, second] = page.querySelectorAll<HTMLInputElement>('input');
    expect(await said(() => first.focus())).toEqual(['Напрямок. сторони, перемикач, вибрано.']);
    expect(await said(() => second.focus())).toEqual(['годинник, перемикач, не вибрано.']);
  });

  it('reads the question of a dialog before its first button', async () => {
    await show('');
    const dialog = `<div role="alertdialog" aria-labelledby="t" aria-describedby="d">
      <h2 id="t">Видалити фото?</h2><p id="d">Цю дію не можна скасувати.</p><button>Скасувати</button></div>`;
    expect(
      await said(() => {
        page.insertAdjacentHTML('beforeend', dialog);
        $('[role=alertdialog] button').focus();
      }),
    ).toEqual(['Видалити фото? Цю дію не можна скасувати. Кнопка 1: «Скасувати».']);
  });

  it('drops a pending announcement when typing an email or returning from a screenshot', async () => {
    await show('<input type="email" aria-label="Пошта"><button>Далі</button>');
    const email = $('input');
    expect(
      await said(() => {
        email.focus();
        email.dispatchEvent(new InputEvent('input', { data: 'a', bubbles: true }));
      }),
    ).toEqual([]);
    expect(
      await said(() => {
        $('button').focus();
        window.dispatchEvent(new Event('blur'));
        window.dispatchEvent(new Event('focus'));
        $('button').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      }),
    ).toEqual([]);
  });

  it('is silent while the person types and never says a password', async () => {
    await show(
      '<input aria-label="Назва"><input type="password" aria-label="Пароль" value="Secret1">',
    );
    const type = (el: HTMLElement, data: string | null, inputType = 'insertText') =>
      el.dispatchEvent(new InputEvent('input', { data, inputType, bubbles: true }));
    const [name, password] = page.querySelectorAll<HTMLInputElement>('input');
    expect(await said(() => type(name, 'к'))).toEqual([]);
    expect(await said(() => type(password, 'S'))).toEqual([]);
    expect(await said(() => type(name, null, 'deleteContentBackward'))).toEqual(['видалено']);
    expect(await said(() => type(password, null, 'insertFromPaste'))).toEqual([
      'введено символів: 7',
    ]);
    expect((await said(() => password.focus())).join()).not.toContain('Secret1');
  });

  it('says no letter of a password that is shown on the screen', async () => {
    await show('<input type="text" autocomplete="new-password" aria-label="Пароль" value="ab">');
    const password = page.querySelector('input')!;
    password.setSelectionRange(0, 0);
    expect(
      await said(() =>
        password.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true })),
      ),
    ).toEqual([]);
  });

  it('names the letter to which the arrows lead, so that a text can be checked', async () => {
    await show(
      '<input aria-label="Назва" value="к.@"><input type="password" value="ab"><input type="email" value="a@b">',
    );
    const [name, password, email] = page.querySelectorAll<HTMLInputElement>('input');
    const lead = (el: HTMLInputElement, key: string, place: number) =>
      said(() => {
        if (el !== email) {
          el.setSelectionRange(place, place);
        }
        el.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
      });
    expect(await lead(name, 'Home', 0)).toEqual(['к']);
    expect(await lead(name, 'ArrowRight', 1)).toEqual(['крапка']);
    expect(await lead(name, 'ArrowRight', 3)).toEqual([]);
    expect(await lead(name, 'а', 0)).toEqual([]);
    expect(await lead(password, 'ArrowLeft', 0)).toEqual([]);
    expect(await lead(email, 'ArrowLeft', 0)).toEqual([]);
  });

  it('says the new value of a control', async () => {
    await show(
      '<input type="range" value="80" aria-label="Гучність"><input type="checkbox" aria-label="Ключі">',
    );
    const [range, box] = page.querySelectorAll<HTMLInputElement>('input');
    const change = (el: HTMLElement) => el.dispatchEvent(new Event('input', { bubbles: true }));
    expect(
      await said(() => {
        range.setAttribute('aria-valuetext', '90%');
        change(range);
      }),
    ).toEqual(['90%']);
    expect(await said(() => box.click())).toEqual(['Ключі, прапорець, позначено.']);
    await said(() => box.focus());
    expect(await said(() => box.click())).toEqual(['не позначено']);
  });

  it('reads the screen anew when a pressed button has changed it and leads to its title', async () => {
    await show('<h2 tabindex="-1">Фото</h2><p>Готово.</p><button>Оновити</button>');
    expect(await said(() => $('h2').focus())).toEqual(['Фото. Готово. Кнопка 1: «Оновити».']);
  });

  it('does not repeat what stands before the title it was led to', async () => {
    await show(`<h1>Режими</h1><p>Довгий опис.</p><button>Помічник</button>
      <h2 tabindex="-1">Прохання надіслано</h2><p>Чекайте.</p>`);
    expect(await said(() => $('h2').focus())).toEqual(['Прохання надіслано. Чекайте.']);
  });

  it('leaves messages of a page that is being drawn to the one who tells the page', async () => {
    await show('<div class="s"></div>');
    const add = () => $('.s').insertAdjacentHTML('beforeend', '<p role="status">Збираємо</p>');
    const settled = TestBed.inject(Screen).settled();
    expect(await said(add)).toEqual([]);
    await settled;
    expect(await said(add)).toEqual(['Збираємо']);
  });

  it('does not read a page twice when the focus goes to a title while it is being drawn', async () => {
    await show('<h2 tabindex="-1">Звернення</h2><p>Не працює.</p>');
    const settled = TestBed.inject(Screen).settled();
    expect(await said(() => $('h2').focus())).toEqual([]);
    await settled;
  });

  it('reads the list that a button has opened', async () => {
    await show(`<button aria-expanded="false" aria-controls="names">Весь каталог</button>
      <ul id="names"><li>Ключі</li><li>Чашка</li></ul>`);
    await said(() => $('button').focus());
    expect(await said(() => $('button').setAttribute('aria-expanded', 'true'))).toEqual([
      'розгорнуто. Ключі, Чашка.',
    ]);
  });

  it('says the error before the new focus and the status after it', async () => {
    await show('<p role="status" class="s"></p><button>Увійти</button>');
    expect(
      await said(() => {
        $('.s').innerHTML = '<p>Код</p><p aria-label="4 8 2">482</p><i aria-hidden="true">x</i>';
        $('main').insertAdjacentHTML('beforeend', '<p role="alert">Неправильний пароль</p>');
        $('button').focus();
      }),
    ).toEqual(['Неправильний пароль', 'Кнопка «Увійти».', 'Код 4 8 2']);
  });

  it('does not cut an answer that came right after the focus', async () => {
    await show('<button>Голосове керування</button>');
    speech.instant = false;
    const heard = await said(() => {
      $('button').focus();
      void TestBed.inject(Narrator).say('Слухаю');
    });
    expect(heard).toEqual(['Слухаю']);
    await speech.finish();
    expect(heard).toEqual(['Слухаю', 'Кнопка «Голосове керування».']);
  });

  it('keeps an unresolved error on repeat without returning to the old focus', async () => {
    await show('<input data-thing-search aria-label="Знайти річ"><button>Далі</button>');
    const error = document.createElement('p');
    error.setAttribute('role', 'alert');
    error.textContent = 'Виберіть річ.';
    expect(
      await said(() => {
        $('main').append(error);
        $('input').focus();
      }),
    ).toEqual([
      'Виберіть річ.',
      'Знайти річ. Введіть назву й натисніть стрілку вниз, щоб перейти до першого результату.',
    ]);
    await said(() => $('button').focus());
    const narrator = TestBed.inject(Narrator);
    expect(await said(() => narrator.repeat())).toEqual(['Виберіть річ.', 'Кнопка «Далі».']);
    error.remove();
    await said(() => $('input').focus());
    expect(await said(() => narrator.repeat())).toEqual([
      'Знайти річ. Введіть назву й натисніть стрілку вниз, щоб перейти до першого результату.',
    ]);
  });

  it('reads the same validation error only once on each failed submission', async () => {
    await show(`<form><mat-form-field><input type="email" aria-label="Пошта">
      <div aria-live="polite"></div></mat-form-field></form>`);
    const input = $('input');
    const error = 'Введіть коректну адресу пошти';
    await said(() => input.focus());
    const submit = () => $('form').dispatchEvent(new Event('submit', { bubbles: true }));
    expect(
      await said(() => {
        $('[aria-live]').innerHTML =
          `<mat-error role="alert" data-field-action>${error}</mat-error>`;
        submit();
      }),
    ).toEqual([error]);
    expect(await said(submit)).toEqual([error]);
  });

  it('repeats the whole warning after stopping a confirmation dialog', async () => {
    await show('');
    speech.instant = false;
    const heard = await said(() => {
      page.insertAdjacentHTML(
        'beforeend',
        `<div role="alertdialog">
        <h2>Видалити «Кухня»?</h2><p>Цю дію не можна скасувати.</p>
        <button cdkFocusInitial>Скасувати</button><button>Видалити</button></div>`,
      );
      $('[role=alertdialog] button').focus();
    });
    const narrator = TestBed.inject(Narrator);
    narrator.stop(true);
    expect(heard[0]).toContain('Видалити «Кухня»? Цю дію не можна скасувати.');
    expect(await said(() => narrator.repeat())).toEqual([heard[0]]);
    expect(document.activeElement?.textContent).toBe('Скасувати');
  });

  it('says a value once when the label has it too', async () => {
    await show('<label>Гучність: 80% <input type="range" value="80" aria-valuetext="80%"></label>');
    expect(await said(() => $('input').focus())).toEqual(['Гучність: 80%, повзунок.']);
  });

  it('does not repeat what the voice control has just said', async () => {
    await show('<p role="status"></p>');
    TestBed.inject(Narrator).willBeAnnounced('Слухаю');
    expect(await said(() => ($('[role=status]').textContent = 'Слухаю'))).toEqual([]);
    expect(await said(() => ($('[role=status]').textContent = 'Збережено'))).toEqual(['Збережено']);
  });

  it('reads all the text of the page with Alt+arrows, from its beginning', async () => {
    await show(`<h1>Пакети</h1><p>Див. <a href="/y">підписку</a> тут.</p><span hidden>ні</span>
      <table><thead><tr><th>Стан</th></tr></thead><tbody><tr><td>Готовий</td></tr></tbody></table>
      <button disabled>Зібрати</button>`);
    $('nav a').focus();
    const router = TestBed.inject(Router);
    await said(() => router.navigateByUrl('/'));
    expect(document.activeElement).toBe($('nav a'));
    await said(() => router.navigateByUrl('/other'));
    expect(document.activeElement).toBe($('main'));
    const heard: string[] = [];
    for (let i = 0; i < 9; i++) {
      heard.push(...(await said(() => press('ArrowDown'))));
    }
    expect(heard).toEqual([
      'Пакети, заголовок.',
      'Див.',
      'Кнопка «підписку».',
      'тут.',
      'Стан.',
      'Стан: Готовий.',
      'Кнопка «Зібрати», зараз недоступно.',
      'Кінець сторінки.',
      'Кінець сторінки.',
    ]);
    expect(await said(() => press('ArrowUp'))).toEqual(['Стан: Готовий.']);
    // The focus follows, so that Tab goes on from here.
    expect(document.activeElement).toBe($('td'));
    await said(() => press('ArrowUp'));
    await said(() => press('ArrowUp'));
    await said(() => press('ArrowUp'));
    expect(document.activeElement).toBe($('main a'));
    expect($('td').hasAttribute('tabindex')).toBe(false);
  });

  it('goes past text that repeats inside one paragraph', async () => {
    await show('<p>або <a href="/a">ключі</a> або <a href="/b">чашка</a> або</p>');
    $('nav a').focus();
    await settled();
    const heard: string[] = [];
    for (let i = 0; i < 6; i++) {
      heard.push(...(await said(() => press('ArrowDown'))));
    }
    expect(heard.at(-1)).toBe('Кінець сторінки.');
  });

  it('says only what comes of voice commands while the site is not read aloud', async () => {
    await show('<button>Далі</button><p role="status"></p>');
    const narrator = TestBed.inject(Narrator);
    narrator.turnOff();
    narrator.followVoiceControl(true);
    TestBed.tick();
    expect(await said(() => $('button').focus())).toEqual([]);
    expect(await said(() => ($('[role=status]').textContent = 'Збережено'))).toEqual(['Збережено']);

    $('nav a').focus();
    narrator.noteCommand();
    expect(await said(() => $('button').focus())).toEqual(['Кнопка «Далі».']);
    narrator.followVoiceControl(false);
    TestBed.tick();
    expect(await said(() => ($('[role=status]').textContent = 'Ще раз'))).toEqual([]);
  });

  it('does not say what dictation has told already', async () => {
    await show('<input aria-label="Назва">');
    const input = $<HTMLInputElement>('input');
    expect(
      await said(() => {
        TestBed.inject(Narrator).handle(input);
        input.focus();
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }),
    ).toEqual([]);
  });

  it('says nothing when it is off', async () => {
    await show('<button>Зберегти</button>');
    TestBed.inject(Narrator).chooseReader(true);
    TestBed.tick();
    expect(await said(() => $('button').focus())).toEqual([]);
    expect(await said(() => press('ArrowDown'))).toEqual([]);
  });
});
