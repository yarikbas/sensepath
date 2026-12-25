import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/i18n';
import { Narrator } from '../narrator/narrator';
import { Back } from './back';
import { PageKeys } from './page-keys';

describe('PageKeys', () => {
  let page: HTMLElement;
  let clicked: string[];
  const mode = signal<'all' | 'off'>('all');
  const narrator = { mode, repeat: vi.fn(), stop: vi.fn(), willBeAnnounced: vi.fn() };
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

  it('presses the main button with Enter and the others with digits', async () => {
    await show(three);
    expect(press('Enter')).toBe(true);
    expect(press('3')).toBe(true);
    expect(press('1')).toBe(true);
    expect(clicked).toEqual(['a', 'c', 'a']);
    expect(press('4')).toBe(false);
  });

  it('writes the keys on the buttons and follows the changes of the page', async () => {
    await show(three);
    const keys = () =>
      [...page.querySelectorAll('[data-key]')].map((el) => [el.id, el.getAttribute('data-key')]);
    expect(keys()).toEqual([
      ['a', 'Enter'],
      ['b', '2'],
      ['c', '3'],
    ]);
    page.querySelector<HTMLElement>('#a')!.hidden = true;
    await new Promise((r) => setTimeout(r));
    expect(keys()).toEqual([
      ['b', 'Enter'],
      ['c', '2'],
    ]);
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

  it('repeats with Space and goes back with Escape', async () => {
    await show(three);
    page.querySelector<HTMLElement>('#b')!.focus();
    expect(press(' ')).toBe(true);
    expect(narrator.repeat).toHaveBeenCalledTimes(1);
    expect(narrator.stop).not.toHaveBeenCalled();
    press('Escape');
    expect(back.go).toHaveBeenCalledTimes(1);
    expect(narrator.stop).toHaveBeenCalledTimes(1);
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
