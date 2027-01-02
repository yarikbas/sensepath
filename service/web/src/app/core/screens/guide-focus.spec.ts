import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/i18n';
import { FakeSpeech } from '../../../testing/speech';
import { Narrator } from '../narrator/narrator';
import { SPEECH_OUTPUT } from '../voice/speech';
import { GuideFocus } from './guide-focus';

describe('GuideFocus', () => {
  let page: HTMLElement;
  let focus: GuideFocus;

  const HOME = `<h1 tabindex="-1">Вітаємо</h1><a href="#a" id="a">Речі</a>
    <section data-guide><a href="#next" id="next">Під’єднати пристрій</a></section>`;
  const show = (html: string) => (page.innerHTML = `<main id="main-content">${html}</main>`);
  const focused = () => document.activeElement!.id;
  const settled = () => new Promise((r) => setTimeout(r, 250));

  beforeEach(() => {
    localStorage.clear();
    page = document.createElement('div');
    document.body.append(page);
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [{ provide: SPEECH_OUTPUT, useValue: new FakeSpeech() }],
    });
    focus = TestBed.inject(GuideFocus);
  });
  afterEach(() => page.remove());

  it('chooses the next step, so that Enter alone goes there', () => {
    show(HOME);
    page.querySelector('h1')!.focus();
    expect(focus.offer()).toBe(true);
    expect(focused()).toBe('next');
  });

  it('waits on arrival until the page is still, or a screen reader loses its place', async () => {
    show(HOME);
    const arrived = focus.arrive();
    page.querySelector('h1')!.append(', Олена');
    await new Promise((r) => setTimeout(r, 50));
    expect(document.activeElement).toBe(document.body);
    await arrived;
    expect(focused()).toBe('next');
  });

  it('takes the focus from nothing the person is using', () => {
    show(HOME);
    document.getElementById('a')!.focus();
    expect(focus.offer()).toBe(false);
    expect(focused()).toBe('a');
  });

  it('leaves the focus to the assistant and to a screen reader', () => {
    show(HOME);
    const narrator = TestBed.inject(Narrator);
    narrator.set(true);
    expect(focus.offer()).toBe(false);
    narrator.set(false);
    narrator.chooseReader(true);
    expect(focus.offer()).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });

  it('leads on through the pages that follow, until the person goes another way', async () => {
    show(HOME);
    focus.offer();
    document.getElementById('next')!.click();
    show('<h1>Пристрій</h1><button id="b">Далі</button><button id="c">Інше</button>');
    await settled();
    expect(focused()).toBe('b');
    document.getElementById('c')!.click();
    show('<h1>Інше</h1><button id="d">Далі</button>');
    await settled();
    expect(document.activeElement).toBe(document.body);
  });

  it('waits on a page where there is nothing to press yet, and for the answer to a press', async () => {
    show(HOME);
    focus.offer();
    document.getElementById('next')!.click();
    show('<h1>Пристрій</h1><p>Шукаю пристрій…</p>');
    await settled();
    show('<h1>Пристрій</h1><button id="b">Під’єднати</button>');
    await settled();
    expect(focused()).toBe('b');
    document.getElementById('b')!.click();
    await settled();
    show('<h2 id="done" tabindex="-1">Готово</h2><button id="e">Завантажити</button>');
    document.getElementById('done')!.focus();
    await settled();
    expect(focused()).toBe('e');
  });

  it('goes on only with a main button or a field where a page is full of things', async () => {
    document.body.classList.add('workspace');
    try {
      show(HOME);
      focus.offer();
      document.getElementById('next')!.click();
      show('<h1>Датасет</h1><a href="#e">Змінити</a>');
      await settled();
      expect(document.activeElement).toBe(document.body);
      show('<button id="m" class="mat-mdc-unelevated-button">Зберегти</button>');
      await settled();
      expect(focused()).toBe('m');
    } finally {
      document.body.classList.remove('workspace');
    }
  });

  it('never chooses what cannot be undone', async () => {
    show(HOME);
    focus.offer();
    document.getElementById('next')!.click();
    show('<h1>Видалити?</h1><button id="b" data-voice-confirm>Так, видалити</button>');
    await settled();
    expect(document.activeElement).toBe(document.body);
  });
});
