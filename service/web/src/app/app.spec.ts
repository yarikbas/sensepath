import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Component, signal } from '@angular/core';
import { App } from './app';
import { Assistant } from './core/assistant/assistant';
import { AssistantSwitch } from './core/assistant/assistant-switch';
import { AuthService } from './core/auth/auth.service';
import { SiteLanguage } from './core/i18n/site-language';
import { Narrator } from './core/narrator/narrator';
import { PageNarrator } from './core/narrator/page-narrator';
import { News } from './core/news/news.service';
import { VoiceControlService } from './core/voice/voice-control.service';
import { translocoTesting } from '../testing/i18n';

@Component({ template: '' })
class Blank {}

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
    notice: signal(false),
    reading: signal(false),
    agree: vi.fn(),
    dictate: vi.fn(),
  };
  const assistant = {
    on: signal(false),
    asking: signal<'reader' | 'microphone' | null>(null),
    blocked: signal(false),
    mute: signal(false),
    toggle: vi.fn(),
    turnOn: vi.fn(),
    refuse: vi.fn(),
    readWith: vi.fn(),
    hush: vi.fn(),
  };
  const answers = { open: vi.fn() };
  const pageNarrator = vi.fn(() => ({}));
  const narrator = {
    on: signal(false),
    mode: () => (narrator.on() ? 'all' : 'off'),
    voiceMissing: signal(false),
    turnOn: vi.fn(),
    turnOff: vi.fn(),
  };

  async function render() {
    await TestBed.configureTestingModule({
      imports: [App, translocoTesting()],
      providers: [
        provideRouter([
          { path: '', title: 'pages.home', component: Blank },
          { path: 'device', title: 'pages.device', component: Blank },
          { path: 'device/model', title: 'pages.model', component: Blank },
          { path: 'device/model/items', title: 'pages.items', component: Blank },
        ]),
        { provide: AuthService, useValue: auth },
        { provide: Assistant, useValue: answers },
        { provide: AssistantSwitch, useValue: assistant },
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
    pageNarrator.mockClear();
    narrator.on.set(false);
    narrator.voiceMissing.set(false);
    [assistant.on, assistant.blocked, assistant.mute].forEach((f) => f.set(false));
    assistant.asking.set(null);
    vi.clearAllMocks();
  });

  it('offers the other language on every page, in that language', async () => {
    const { el } = await render();
    const change = vi
      .spyOn(TestBed.inject(SiteLanguage), 'change')
      .mockImplementation(() => undefined);
    const button = el.querySelector<HTMLButtonElement>('button.language')!;
    expect([button.lang, button.textContent?.trim()]).toEqual(['en', 'English']);
    expect(button.getAttribute('aria-label')).toBe('English: read the site in English');
    button.click();
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('starts with the switch of the assistant, for the eye and for the keyboard', async () => {
    const { el, fixture } = await render();
    const first = el.querySelector<HTMLButtonElement>('button, a, input')!;
    expect(first.textContent).toContain('Асистент');
    expect(first.getAttribute('aria-label')).toBe('Голосовий асистент');
    expect(first.getAttribute('aria-pressed')).toBe('false');
    first.click();
    expect(assistant.toggle).toHaveBeenCalledTimes(1);
    assistant.on.set(true);
    fixture.detectChanges();
    expect(first.getAttribute('aria-pressed')).toBe('true');
  });

  it('turns the assistant on and off with Alt+V on any layout', async () => {
    await render();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'м', code: 'KeyV', altKey: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', altKey: true }));
    expect(assistant.toggle).toHaveBeenCalledTimes(2);
  });

  it('asks right after the switch, a screen reader of their own first, and takes three answers', async () => {
    assistant.asking.set('reader');
    assistant.mute.set(true);
    const { el } = await render();
    const panel = el.querySelector('.assistant-panel')!;
    expect(panel.querySelector('h2')!.textContent).toContain('Хто читатиме вам сайт?');
    expect(panel.textContent).not.toContain('Google');
    expect(panel.textContent).toContain('Натисніть будь-яку клавішу');
    expect(el.querySelectorAll('button, a')[1]).toBe(panel.querySelector('button.own'));
    panel.querySelector<HTMLButtonElement>('button.site')!.click();
    expect(assistant.readWith).toHaveBeenCalledWith(false);
    panel.querySelector<HTMLButtonElement>('button.without')!.click();
    expect(assistant.refuse).toHaveBeenCalledTimes(1);
    panel.querySelector<HTMLButtonElement>('button.own')!.click();
    expect(assistant.readWith).toHaveBeenCalledWith(true);
  });

  it('asks only about the microphone when it knows who reads the site', async () => {
    assistant.asking.set('microphone');
    const { el } = await render();
    const panel = el.querySelector('.assistant-panel')!;
    expect(panel.textContent).toContain('Google');
    expect(panel.querySelector('button.own')).toBeNull();
    panel.querySelector<HTMLButtonElement>('button.allow')!.click();
    expect(assistant.readWith).toHaveBeenCalledWith(false);
  });

  it('gives the focus to the switch when the question goes away', async () => {
    assistant.asking.set('reader');
    const { el, fixture } = await render();
    document.body.appendChild(el);
    el.querySelector<HTMLButtonElement>('button.without')!.focus();
    assistant.asking.set(null);
    await fixture.whenStable();
    expect(el.querySelector('.assistant-panel')).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('button.assistant-switch'));
    el.remove();
  });

  it('explains how to allow the microphone the browser does not give', async () => {
    assistant.blocked.set(true);
    const { el } = await render();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('дозвольте мікрофон');
  });

  it('has a skip link to the main content', async () => {
    const { el } = await render();
    const skip = el.querySelector('a.skip-link')!;
    expect(skip.getAttribute('href')).toBe('#main-content');
    expect(skip.textContent).toContain('Перейти до основного вмісту');
    expect(el.querySelector('main#main-content')).not.toBeNull();
  });

  const pages = (el: HTMLElement) =>
    [...el.querySelectorAll('nav a')].map((a) => a.getAttribute('href'));

  it('shows login and sign-up to guests', async () => {
    const { el } = await render();
    expect(pages(el)).toEqual(['/', '/register', '/login']);
  });

  it('has one link home: the logo, called the home page', async () => {
    const { el } = await render();
    const home = el.querySelectorAll('nav a[href="/"]');
    expect(home).toHaveLength(1);
    expect(home[0].getAttribute('aria-label')).toBe('SensePath, головна сторінка');
  });

  it.each([
    ['user', ['/', '/device', '/support', '/profile']],
    ['helper', ['/', '/datasets', '/training', '/models', '/support', '/profile']],
    ['annotator', ['/', '/labeling', '/support', '/profile']],
    ['support', ['/', '/support-queue', '/admin/users', '/profile']],
  ])('shows a person with the role %s only its pages', async (role, expected) => {
    auth.isAuthenticated.set(true);
    auth.roles.set([role]);
    const { el } = await render();
    expect(pages(el)).toEqual(expected);
  });

  it('shows where the person is and leads one level up', async () => {
    auth.isAuthenticated.set(true);
    auth.roles.set(['user']);
    const { el, fixture } = await render();
    const router = TestBed.inject(Router);
    const device = el.querySelector('nav a[href="/device"]')!;
    await router.navigateByUrl('/device');
    await fixture.whenStable();
    expect(device.textContent).toContain('Конфігурація пристрою');
    expect(device.getAttribute('aria-current')).toBe('page');
    expect(el.querySelector('a.up')).toBeNull();

    await router.navigateByUrl('/device/model/items');
    await fixture.whenStable();
    expect(device.getAttribute('aria-current')).toBe('true');
    const up = el.querySelector('main a.up')!;
    expect(up.textContent).toContain('Назад: Моя модель');
    expect(up.getAttribute('href')).toBe('/device/model');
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

  it('shows who recognises speech and lets the person agree or not', async () => {
    voice.notice.set(true);
    const { el } = await render();
    const notice = el.querySelector('.voice-notice')!;
    expect(notice.textContent).toContain('Google');
    expect(notice.querySelector('button.agree')!.textContent.trim()).toBe('Увімкнути мікрофон');
    notice.querySelector<HTMLButtonElement>('button.agree')!.click();
    expect(voice.agree).toHaveBeenCalledTimes(1);
    notice.querySelector<HTMLButtonElement>('button.refuse')!.click();
    expect(assistant.hush).toHaveBeenCalledTimes(1);
  });

  it('keeps the keyboard focus when the panel with the pressed button disappears', async () => {
    voice.notice.set(true);
    const { el } = await render();
    document.body.appendChild(el);
    const refuse = el.querySelector<HTMLButtonElement>('button.refuse')!;
    refuse.focus();
    refuse.click();
    expect(document.activeElement).toBe(el.querySelector('button.assistant-switch'));

    const brand = el.querySelector<HTMLElement>('a.brand')!;
    brand.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.activeElement).toBe(brand);
    el.remove();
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
    expect(assistant.hush).toHaveBeenCalledTimes(2);
  });

  it('turns reading aloud alone on and off with Alt+O on any layout', async () => {
    await render();
    const press = (key: string) =>
      document.dispatchEvent(new KeyboardEvent('keydown', { key, code: 'KeyO', altKey: true }));
    press('o');
    expect(narrator.turnOn).toHaveBeenCalledTimes(1);
    narrator.on.set(true);
    press('щ');
    expect(narrator.turnOff).toHaveBeenCalledTimes(1);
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

  it('says what to do when there is no Ukrainian voice', async () => {
    narrator.voiceMissing.set(true);
    const { el } = await render();
    expect(el.querySelector('.voice-missing')?.textContent).toContain('Перевірте інтернет');
  });

  it('opens the prepared answers with Alt+Q on any layout', async () => {
    await render();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'й', code: 'KeyQ', altKey: true }));
    expect(answers.open).toHaveBeenCalledTimes(1);
  });
});
