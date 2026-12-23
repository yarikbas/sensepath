import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { App } from './app';
import { Assistant } from './core/assistant/assistant';
import { AuthService } from './core/auth/auth.service';
import { Narrator } from './core/narrator/narrator';
import { PageNarrator } from './core/narrator/page-narrator';
import { News } from './core/news/news.service';
import { VoiceControlService } from './core/voice/voice-control.service';
import { translocoTesting } from '../testing/i18n';

describe('App shell', () => {
  const auth = {
    isAuthenticated: signal(false),
    user: signal(null),
    roles: signal<string[]>([]),
    mode: () => auth.roles()[0] ?? null,
    hasAnyRole: (roles: string[]) => roles.includes(auth.roles()[0]),
    logout: vi.fn(async () => undefined),
  };
  const news = { answers: signal<unknown[]>([]), returned: signal<unknown[]>([]) };
  const voice = {
    active: signal(false),
    notice: signal(false),
    reading: signal(false),
    toggle: vi.fn(),
    dictate: vi.fn(),
    silence: vi.fn(),
  };

  const assistant = { open: vi.fn() };
  const pageNarrator = vi.fn(() => ({}));
  const narrator = {
    on: signal(false),
    mode: () => (narrator.on() ? 'all' : 'off'),
    inviting: signal(false),
    voiceMissing: signal(false),
    invite: vi.fn(),
    turnOn: vi.fn(),
    turnOff: vi.fn(),
    useOwnReader: vi.fn(),
  };

  async function render() {
    await TestBed.configureTestingModule({
      imports: [App, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: Assistant, useValue: assistant },
        { provide: News, useValue: news },
        { provide: VoiceControlService, useValue: voice },
        { provide: Narrator, useValue: narrator },
        { provide: PageNarrator, useFactory: pageNarrator },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    auth.isAuthenticated.set(false);
    auth.roles.set([]);
    voice.notice.set(false);
    voice.reading.set(false);
    voice.toggle.mockClear();
    voice.silence.mockClear();
    pageNarrator.mockClear();
    narrator.on.set(false);
    narrator.inviting.set(false);
    narrator.voiceMissing.set(false);
    [narrator.invite, narrator.turnOn, narrator.turnOff, narrator.useOwnReader].forEach((f) =>
      f.mockClear(),
    );
  });

  it('starts with a skip link to the main content', async () => {
    const { el } = await render();
    const skip = el.querySelector('a.skip-link')!;
    expect(skip.getAttribute('href')).toBe('#main-content');
    expect(skip.textContent).toContain('Перейти до основного вмісту');
    expect(el.querySelector('main#main-content')).not.toBeNull();
  });

  it('shows login and sign-up to guests', async () => {
    const { el } = await render();
    const nav = el.querySelector('nav')!.textContent!;
    expect(nav).toContain('Увійти');
    expect(nav).toContain('Зареєструватися');
    expect(nav).not.toContain('Профіль');
  });

  it('shows device pages, profile and logout to a device user, and nothing about training', async () => {
    auth.isAuthenticated.set(true);
    auth.roles.set(['user']);
    const { el } = await render();
    const nav = el.querySelector('nav')!.textContent!;
    expect(nav).toContain('Профіль');
    expect(el.querySelector('nav a[href="/datasets"]')?.textContent).toContain('Мої речі');
    expect(el.querySelector('nav a[href="/training"]')).toBeNull();
    expect(el.querySelector('nav a[href="/models"]')).toBeNull();
    expect(el.querySelector('nav a[href="/settings"]')?.textContent).toContain('Налаштування');
    expect(el.querySelector('nav a[href="/devices"]')?.textContent).toContain('Пристрої');
    expect(el.querySelector('nav a[href="/packages"]')?.textContent).toContain('Пакети');
    expect(el.querySelector('nav a[href="/billing"]')?.textContent).toContain('Підписка');
    expect(nav).not.toContain('Перевірка');
    expect(el.textContent).toContain('Вийти');
  });

  const pages = (el: HTMLElement) =>
    [...el.querySelectorAll('nav a')].map((a) => a.getAttribute('href'));

  it.each([
    ['helper', ['/', '/datasets', '/training', '/models', '/billing', '/support', '/profile']],
    ['annotator', ['/', '/labeling', '/support', '/profile']],
    ['support', ['/', '/support-queue', '/admin/users', '/profile']],
  ])('shows a person with the role %s only its pages', async (role, expected) => {
    auth.isAuthenticated.set(true);
    auth.roles.set([role]);
    const { el } = await render();
    expect(pages(el)).toEqual(expected);
  });

  it('names the mode and leads back when the person left the usual one', async () => {
    auth.isAuthenticated.set(true);
    auth.roles.set(['helper', 'user']);
    const { el, fixture } = await render();
    const link = el.querySelector('a.mode')!;
    expect(link.textContent).toContain('Режим: Помічник');
    expect(link.getAttribute('href')).toBe('/settings/mode');

    auth.roles.set(['user', 'helper']);
    await fixture.whenStable();
    expect(el.querySelector('a.mode')).toBeNull();
  });

  it('counts in the menu what waits for the person', async () => {
    auth.isAuthenticated.set(true);
    auth.roles.set(['helper']);
    const { fixture, el } = await render();
    expect(el.querySelector('nav .count')).toBeNull();

    news.answers.set([{}, {}]);
    news.returned.set([{}]);
    fixture.detectChanges();
    expect(el.querySelector('nav a[href="/support"]')?.textContent).toContain(
      '(нових відповідей: 2)',
    );
    expect(el.querySelector('nav a[href="/datasets"]')?.textContent).toContain(
      '(повернуто на доопрацювання: 1)',
    );
  });

  it('shows the review queue to admins only', async () => {
    auth.isAuthenticated.set(true);
    auth.roles.set(['admin']);
    const { el } = await render();
    expect(el.querySelector('nav a[href="/review"]')?.textContent).toContain('Перевірка');
    expect(el.querySelector('nav a[href="/devices"]')).toBeNull();
  });

  it('toggles voice control with the button and with Alt+V', async () => {
    const { el } = await render();
    const button = el.querySelector<HTMLButtonElement>('button.voice-toggle')!;
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.getAttribute('aria-label')).toBe('Увімкнути голосове керування');
    button.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', altKey: true }));
    expect(voice.toggle).toHaveBeenCalledTimes(2);
  });

  it('knows the Alt+V key on the Ukrainian layout too, where it types "м"', async () => {
    await render();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'м', code: 'KeyV', altKey: true }));
    expect(voice.toggle).toHaveBeenCalledTimes(1);
  });

  it('shows who recognises speech and lets the person agree or not', async () => {
    voice.notice.set(true);
    const { el } = await render();
    const notice = el.querySelector('.voice-notice')!;
    expect(notice.textContent).toContain('Google');
    notice.querySelector<HTMLButtonElement>('button.agree')!.click();
    expect(voice.toggle).toHaveBeenCalledTimes(1);
    notice.querySelector<HTMLButtonElement>('button.refuse')!.click();
    expect(voice.silence).toHaveBeenCalledTimes(1);
  });

  it('keeps the keyboard focus when the panel with the pressed button disappears', async () => {
    voice.notice.set(true);
    const { el } = await render();
    document.body.appendChild(el);
    const refuse = el.querySelector<HTMLButtonElement>('button.refuse')!;
    refuse.focus();
    refuse.click();
    expect(document.activeElement).toBe(el.querySelector('button.voice-toggle'));

    const brand = el.querySelector<HTMLElement>('a.brand')!;
    brand.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.activeElement).toBe(brand);
  });

  it('does not offer to stop reading next to the notice, which has its own buttons', async () => {
    voice.notice.set(true);
    voice.reading.set(true);
    const { el } = await render();
    expect(el.querySelector('button.stop-reading')).toBeNull();
  });

  it('stops reading with a button and with Escape', async () => {
    const { fixture, el } = await render();
    expect(el.querySelector('button.stop-reading')).toBeNull();
    voice.reading.set(true);
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('button.stop-reading')!.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(voice.silence).toHaveBeenCalledTimes(2);
  });

  it('turns reading aloud on and off with a button and with Alt+O on any layout', async () => {
    const { fixture, el } = await render();
    const button = el.querySelector<HTMLButtonElement>('button.narration-toggle')!;
    expect(button.getAttribute('aria-label')).toBe('Читати сайт уголос');
    button.click();
    expect(narrator.turnOn).toHaveBeenCalledTimes(1);

    narrator.on.set(true);
    fixture.detectChanges();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'щ', code: 'KeyO', altKey: true }));
    expect(narrator.turnOff).toHaveBeenCalledTimes(1);
  });

  it('offers to read aloud on the first Tab and takes three answers', async () => {
    narrator.inviting.set(true);
    const { el } = await render();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    expect(narrator.invite).toHaveBeenCalled();

    const panel = el.querySelector('.narration-invite')!;
    expect(panel.textContent).toContain('Microsoft');
    panel.querySelector<HTMLButtonElement>('button.narrate')!.click();
    expect(narrator.turnOn).toHaveBeenCalledTimes(1);
    panel.querySelector<HTMLButtonElement>('button.own-reader')!.click();
    expect(narrator.useOwnReader).toHaveBeenCalledTimes(1);
    panel.querySelector<HTMLButtonElement>('button.no-narration')!.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(narrator.turnOff).toHaveBeenCalledTimes(2);
  });

  it('starts reading the pages only when the person has chosen it', async () => {
    const { fixture } = await render();
    expect(pageNarrator).not.toHaveBeenCalled();
    narrator.on.set(true);
    fixture.detectChanges();
    await vi.waitFor(() => expect(pageNarrator).toHaveBeenCalledTimes(1));
  });

  it('dictates into the field with the cursor by Alt+G on any layout', async () => {
    await render();
    const press = () =>
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'п', code: 'KeyG', altKey: true }),
      );
    press();
    expect(voice.dictate).not.toHaveBeenCalled();
    const field = document.body.appendChild(document.createElement('textarea'));
    field.focus();
    press();
    expect(voice.dictate).toHaveBeenCalledWith(field);
    field.remove();
  });

  it('says where to find a Ukrainian voice when the browser has none', async () => {
    narrator.voiceMissing.set(true);
    const { el } = await render();
    expect(el.querySelector('.voice-missing')?.textContent).toContain('Microsoft Edge');
  });

  it('opens the assistant with a button and with Alt+Q on any layout', async () => {
    const { el } = await render();
    const button = el.querySelector<HTMLButtonElement>('button.open-assistant')!;
    expect(button.getAttribute('aria-label')).toBe('Асистент: підказки та відповіді');
    button.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'й', code: 'KeyQ', altKey: true }));
    expect(assistant.open).toHaveBeenCalledTimes(2);
  });
});
