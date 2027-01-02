import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/i18n';
import { Narrator } from '../narrator/narrator';
import { Back } from './back';
import { PageKeys } from './page-keys';
import { Screen } from './screen';

describe('PageKeys', () => {
  let page: HTMLElement;
  let clicked: string[];
  const mode = signal<'all' | 'off'>('all');
  const narrator = {
    mode,
    repeat: vi.fn(),
    say: vi.fn(),
    sayParts: vi.fn(),
    handle: vi.fn(),
    stop: vi.fn(),
    willBeAnnounced: vi.fn(),
    isAnswering: false,
  };
  const back = { go: vi.fn(), way: () => ({}) };

  async function show(html: string): Promise<void> {
    page.innerHTML = `<main id="main-content" tabindex="-1">${html}</main>`;
    await new Promise((r) => setTimeout(r));
    page.querySelector<HTMLElement>('main')!.focus();
  }

  function press(key: string, init: KeyboardEventInit = {}): boolean {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    document.activeElement!.dispatchEvent(event);
    return event.defaultPrevented;
  }

  beforeEach(() => {
    mode.set('all');
    vi.clearAllMocks();
    clicked = [];
    page = document.createElement('div');
    page.addEventListener('click', (e) => clicked.push((e.target as HTMLElement).id));
    document.body.append(page);
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        { provide: Narrator, useValue: narrator },
        { provide: Back, useValue: back },
      ],
    });
    TestBed.inject(PageKeys);
    TestBed.tick();
  });

  afterEach(() => {
    mode.set('off');
    TestBed.tick();
    page.remove();
  });

  const three = `<h1>Пакети</h1><button id="a">А</button>
    <button id="b">Б</button><button id="c">В</button>`;

  it('lets the answer to a command be heard before the button that has become the main one', async () => {
    await show(
      '<button id="a">Гучність</button><button id="s" class="mat-mdc-unelevated-button" hidden>Зберегти</button>',
    );
    document.getElementById('a')!.focus();
    narrator.isAnswering = true;
    document.getElementById('s')!.hidden = false;
    await new Promise((r) => setTimeout(r));
    narrator.isAnswering = false;
    await vi.waitFor(() => expect(narrator.say).toHaveBeenCalled());
    expect(document.activeElement!.id).toBe('s');
    expect(narrator.handle).toHaveBeenCalled();
    expect(narrator.say).toHaveBeenCalledWith('Кнопка «Зберегти».', { wait: true });
  });

  it('presses the main button with Enter and the others with digits', async () => {
    await show(three);
    expect(press('Enter')).toBe(true);
    expect(press('3')).toBe(true);
    expect(press('1')).toBe(true);
    expect(clicked).toEqual(['a', 'c', 'a']);
    expect(press('4')).toBe(false);
  });

  it('opens with 0 the news above the page', async () => {
    await show(three);
    expect(press('0')).toBe(false);
    page.insertAdjacentHTML('afterbegin', '<a id="news" href="#" data-key="0">Відкрити</a>');
    expect(press('0')).toBe(true);
    expect(clicked).toEqual(['news']);
  });

  it('takes a key that is held down for one press', async () => {
    await show(three + '<input id="d">');
    page.querySelector<HTMLElement>('main')?.focus();
    for (const key of ['Enter', '2']) {
      expect(press(key, { repeat: true })).toBe(true);
    }
    expect(clicked).toEqual([]);
    page.querySelector<HTMLElement>('#d')!.focus();
    expect(press('2', { repeat: true })).toBe(false);
    expect(press('Enter', { repeat: true })).toBe(true);
    expect(clicked).toEqual([]);
  });

  it('leaves the keyboard alone after its end', async () => {
    await show(three);
    TestBed.resetTestingModule();
    expect(press('Enter')).toBe(false);
    expect(clicked).toEqual([]);
  });

  it('writes the keys on the buttons and follows the changes of the page', async () => {
    await show(three);
    const keys = () =>
      [...page.querySelectorAll('[data-key]')].map((el) => [el.id, el.getAttribute('data-key')]);
    expect(keys()).toEqual([
      ['a', '1'],
      ['b', '2'],
      ['c', '3'],
    ]);
    page.querySelector<HTMLElement>('#a')!.hidden = true;
    await new Promise((r) => setTimeout(r));
    expect(keys()).toEqual([
      ['b', '1'],
      ['c', '2'],
    ]);
  });

  it('leaves the next step to the reading of the page until the page has been read', async () => {
    await show(three + '<button data-guide id="g">Почати</button>');
    expect(narrator.sayParts).not.toHaveBeenCalled();
    expect(TestBed.inject(Screen).opening(false).at(-1)).toContain('Наступний крок: Почати');
    page.querySelector('#b')!.textContent = 'Бб';
    page.querySelector('#c')!.remove();
    await new Promise((r) => setTimeout(r));
    expect(narrator.sayParts).not.toHaveBeenCalled();
  });

  it('starts the next step with Enter, however late it is known, and moves no digit', async () => {
    await show(three);
    TestBed.inject(Screen).opening(false);
    page.querySelector<HTMLElement>('#a')!.focus();
    page
      .querySelector('main')!
      .insertAdjacentHTML(
        'beforeend',
        '<section data-guide><button id="g">Почати</button></section>',
      );
    await new Promise((r) => setTimeout(r));
    const keys = [...page.querySelectorAll('[data-key]')].map((el) => el.getAttribute('data-key'));
    expect(keys).toEqual(['1', '2', '3', 'Enter']);
    // It waits for the end of what is being read and is told once.
    expect(document.activeElement!.id).toBe('g');
    expect(narrator.handle).toHaveBeenCalled();
    expect(narrator.stop).not.toHaveBeenCalled();
    page.querySelector('#b')!.textContent = 'Бб';
    page.querySelector('#c')!.remove();
    await new Promise((r) => setTimeout(r));
    expect(narrator.sayParts.mock.calls).toEqual([
      [[expect.stringMatching(/^Наступний крок: Почати\. Натисніть Enter/)], true],
    ]);

    page.querySelector<HTMLElement>('main')!.focus();
    expect(press('Enter')).toBe(true);
    expect(press('1')).toBe(true);
    expect(clicked).toEqual(['g', 'a']);
  });

  it('leaves a person who has gone to another button there when the next step appears', async () => {
    await show(three);
    page.querySelector<HTMLElement>('#b')!.focus();
    page
      .querySelector('main')!
      .insertAdjacentHTML('beforeend', '<button data-guide id="g">Почати</button>');
    await new Promise((r) => setTimeout(r));
    expect(document.activeElement!.id).toBe('b');
  });

  it('takes the person along when another button becomes the main one', async () => {
    await show(three);
    const [first, second] = page.querySelectorAll('button');
    const promote = async (el: Element) => {
      page
        .querySelector('.mat-mdc-unelevated-button')
        ?.classList.remove('mat-mdc-unelevated-button');
      el.classList.add('mat-mdc-unelevated-button');
      page.append(document.createElement('p'));
      await new Promise((r) => setTimeout(r));
    };
    first.focus();
    await promote(second);
    expect(document.activeElement).toBe(second);
    // Whoever has gone to a button with the arrows stays there.
    first.focus();
    await promote(page.querySelector('#c')!);
    expect(document.activeElement).toBe(first);
  });

  it('tells the next step after a message about what has been done', async () => {
    await show(`<p role="status" tabindex="-1" id="s">Прибрано</p>${three}`);
    page.querySelector<HTMLElement>('#s')!.focus();
    page.querySelector('#c')!.classList.add('mat-mdc-unelevated-button');
    page.querySelector('main')!.append('.');
    await new Promise((r) => setTimeout(r, 200));
    expect(narrator.say.mock.calls).toEqual([['Кнопка 1: «В».', { wait: true }]]);
  });

  it('goes on with Enter also from a long text; a new line is Shift and Enter', async () => {
    await show(`<textarea id="t"></textarea><button id="a">А</button>`);
    page.querySelector<HTMLElement>('#t')!.focus();
    expect(press('Enter', { shiftKey: true })).toBe(false);
    expect([press('Enter'), clicked]).toEqual([true, ['a']]);
  });

  it('leaves Enter to the button that has the focus', async () => {
    await show(three);
    page.querySelector<HTMLElement>('#b')!.focus();
    expect(press('Enter')).toBe(false);
  });

  it('walks over buttons and fields with the arrows', async () => {
    await show(`<input id="f"><button id="a">А</button>`);
    press('ArrowDown');
    expect(document.activeElement!.id).toBe('f');
    press('ArrowDown');
    expect(document.activeElement!.id).toBe('a');
    press('ArrowDown');
    expect(narrator.repeat).toHaveBeenCalledTimes(1);
    press('ArrowUp');
    expect(document.activeElement!.id).toBe('f');
  });

  it('keeps digits for typing and offers Alt shortcuts', async () => {
    await show(`<input id="t">${three}`);
    const marks = () =>
      [...page.querySelectorAll('[data-key]')].map((b) => b.getAttribute('data-key'));
    expect(marks()).toEqual(['1', '2', '3']);
    page.querySelector<HTMLElement>('#t')!.focus();
    expect(marks()).toEqual(['Enter', 'Alt+2', 'Alt+3']);
    expect(press('2', { altKey: true })).toBe(true);
    expect(clicked).toEqual(['b']);
    // Alt and a digit press the same button wherever the person is.
    page.querySelector<HTMLElement>('#c')!.focus();
    expect(press('1', { altKey: true })).toBe(true);
    expect(press('1', { altKey: true, ctrlKey: true })).toBe(false);
    // Alt with the number pad types a sign of Windows.
    expect(press('1', { altKey: true, code: 'Numpad1' })).toBe(false);
    page.querySelector<HTMLElement>('#t')!.focus();
    press('ArrowDown');
    expect(marks()).toEqual(['1', '2', '3']);
  });

  it('allows digits in the spoken password screen without Alt', async () => {
    await show(`<input data-words-only>${three}`);
    page.querySelector('input')!.focus();
    expect([...page.querySelectorAll('[data-key]')].map((b) => b.getAttribute('data-key'))).toEqual(
      ['Enter', '2', '3'],
    );
    expect(press('2')).toBe(true);
  });

  it('gives a field its letters, digits and spaces', async () => {
    await show(`<input id="f"><button id="a">А</button><textarea id="t">один</textarea>`);
    page.querySelector<HTMLElement>('#f')!.focus();
    expect([press('2'), press(' '), press('Enter')]).toEqual([false, false, false]);
    const text = page.querySelector('textarea')!;
    text.focus();
    text.setSelectionRange(2, 2);
    expect(press('ArrowUp')).toBe(false);
    text.setSelectionRange(0, 0);
    expect(press('ArrowUp')).toBe(true);
    expect(document.activeElement!.id).toBe('a');
  });

  it('marks a box with Enter and with its digit, and changes a list with the arrows', async () => {
    await show(`<button id="a">А</button><label id="l"><input type="checkbox" id="k">К</label>
      <select id="s"><option>раз</option><option>два</option></select>`);
    const box = page.querySelector<HTMLInputElement>('#k')!;
    expect(page.querySelector('#l')!.getAttribute('data-key')).toBe('2');
    press('2');
    expect(box.checked).toBe(true);
    expect(press('Enter')).toBe(true);
    expect([box.checked, clicked.at(-1)]).toEqual([true, 'a']);
    box.focus();
    expect(press('Enter')).toBe(true);
    expect(box.checked).toBe(false);
    press('3');
    const list = page.querySelector('select')!;
    const changed = vi.fn();
    list.addEventListener('change', changed);
    press('ArrowRight');
    press('ArrowRight');
    expect([list.selectedIndex, changed.mock.calls.length]).toEqual([1, 1]);
    clicked = [];
    expect(press('Enter')).toBe(true);
    expect(clicked).toEqual(['a']);
  });

  it('goes back with the key to the left of 1 on any layout', async () => {
    await show(`${three}<input id="t">`);
    page.insertAdjacentHTML('afterbegin', '<a class="back" href="/x">Назад</a>');
    page.querySelector('main')!.append('.');
    await new Promise((r) => setTimeout(r));
    expect(page.querySelector('.back')!.getAttribute('data-key')).toBe('`');
    for (const key of ['`', "'", 'ґ']) {
      expect(press(key, { code: 'Backquote' })).toBe(true);
    }
    expect(back.go).toHaveBeenCalledTimes(3);
    expect(press("'", { code: 'Backquote', repeat: true })).toBe(true);
    // In a field it is a sign like any other.
    page.querySelector<HTMLElement>('#t')!.focus();
    expect(press("'", { code: 'Backquote' })).toBe(false);
    expect(back.go).toHaveBeenCalledTimes(3);
    expect(press("'", { code: 'Backquote', ctrlKey: true })).toBe(true);
    expect(back.go).toHaveBeenCalledTimes(4);
    expect(press('Escape')).toBe(false);
  });

  it('leaves the keyboard alone when the site does not read itself, and with other keys held', async () => {
    await show(three);
    expect(press('2', { ctrlKey: true })).toBe(false);
    expect(press('ArrowDown', { altKey: true })).toBe(false);
    mode.set('off');
    TestBed.tick();
    expect(press('2')).toBe(false);
    expect(page.querySelector('[data-key]')).toBeNull();
    expect(clicked).toEqual([]);
  });
});
