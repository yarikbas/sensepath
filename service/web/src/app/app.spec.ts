import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Component, DestroyRef, signal } from '@angular/core';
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
    asking: signal<'welcome' | 'microphone' | null>(null),
    blocked: signal(false),
    mute: signal(false),
    toggle: vi.fn(),
    turnOn: vi.fn(),
    refuse: vi.fn(),
    readWith: vi.fn(),
    hush: vi.fn(),
    readAgain: vi.fn(),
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
          { path: 'login', title: 'pages.login', component: Blank },
          { path: 'device', title: 'pages.device', component: Blank },
          { path: 'device/model', title: 'pages.model', component: Blank },
          { path: 'device/model/items', title: 'pages.items', component: Blank },
          { path: 'datasets', title: 'pages.datasets', component: Blank },
          { path: 'datasets/new', title: 'pages.datasetNew', component: Blank },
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

  it('has the switch of the assistant last in the top line, in the right corner', async () => {
    const { el, fixture } = await render();
    const last = [...el.querySelectorAll<HTMLButtonElement>('header button, header a')].at(-1)!;
    expect(last.textContent).toContain('Асистент');
    expect(last.getAttribute('aria-label')).toBe('Голосовий асистент');
    expect(last.getAttribute('aria-pressed')).toBe('false');
    last.click();
    expect(assistant.toggle).toHaveBeenCalledTimes(1);
    assistant.on.set(true);
    fixture.detectChanges();
    expect(last.getAttribute('aria-pressed')).toBe('true');
  });

  it('turns the assistant on and off with Alt+V on any layout', async () => {
    await render();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'м', code: 'KeyV', altKey: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', altKey: true }));
    expect(assistant.toggle).toHaveBeenCalledTimes(2);
  });

  describe('on the first screen', () => {
    async function welcome() {
      const { el, fixture } = await render();
      document.body.appendChild(el);
      TestBed.inject(DestroyRef).onDestroy(() => el.remove());
      assistant.asking.set('welcome');
      fixture.detectChanges();
      await fixture.whenStable();
      return { el, fixture, screen: el.querySelector<HTMLElement>('.welcome')! };
    }
    const enter = (target: Element) =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    it('has nothing but two buttons, with the assistant and without it', async () => {
      assistant.mute.set(true);
      const { el, screen } = await welcome();
      const buttons = [...screen.querySelectorAll('button')];
      expect(buttons.map((b) => b.textContent?.trim())).toEqual([
        'Продовжити з голосовим асистентом',
        'Продовжити без голосового асистента',
      ]);
      expect(screen.textContent).toContain('Натисніть будь-яку клавішу');
      expect(el.querySelector<HTMLElement>('header')!.hidden).toBe(true);
      expect(el.querySelector<HTMLElement>('main')!.hidden).toBe(true);
      buttons[0].click();
      expect(assistant.readWith).toHaveBeenCalledWith(false);
      buttons[1].click();
      expect(assistant.refuse).toHaveBeenCalledTimes(1);
    });

    it('goes on with the assistant on Enter, and only a button decides otherwise', async () => {
      const { screen } = await welcome();
      expect(document.activeElement).toBe(screen);
      enter(screen);
      expect(assistant.readWith).toHaveBeenCalledTimes(1);

      screen.querySelector<HTMLButtonElement>('button.without')!.focus();
      enter(document.activeElement!);
      expect(assistant.readWith).toHaveBeenCalledTimes(1);
    });

    it('opens the site with the focus on the switch', async () => {
      const { el, fixture } = await welcome();
      assistant.asking.set(null);
      await fixture.whenStable();
      expect(el.querySelector('.welcome')).toBeNull();
      expect(el.querySelector<HTMLElement>('header')!.hidden).toBe(false);
      expect(document.activeElement).toBe(el.querySelector('button.assistant-switch'));
      enter(document.activeElement!);
      expect(assistant.readWith).not.toHaveBeenCalled();
    });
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
    assistant.asking.set('microphone');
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
    [...el.querySelectorAll('header nav a')].map((a) => a.getAttribute('href'));

  it('leaves the ways of guests and of those with a device to the home page', async () => {
    const { el, fixture } = await render();
    expect(el.querySelector('header nav')).toBeNull();
    expect([...document.body.classList]).toEqual(['simple']);
    auth.isAuthenticated.set(true);
    auth.roles.set(['user']);
    await fixture.whenStable();
    expect(el.querySelector('header nav')).toBeNull();
    auth.roles.set(['helper']);
    await fixture.whenStable();
    expect([...document.body.classList]).toEqual(['workspace']);
  });

  it('shows the name of the site as a picture until the person is past the first steps', async () => {
    const { el, fixture } = await render();
    const top = async (url: string) => {
      await TestBed.inject(Router).navigateByUrl(url);
      await fixture.whenStable();
      const [picture, home] = ['.brand', 'a.home'].map((s) => el.querySelector(`header ${s}`));
      return [picture?.getAttribute('aria-hidden') ?? null, home?.textContent?.trim() ?? null];
    };
    expect(await top('/login')).toEqual(['true', null]);
    auth.isAuthenticated.set(true);
    auth.roles.set(['user']);
    expect(await top('/')).toEqual(['true', null]);
    expect(await top('/device')).toEqual([null, 'Головна']);
    expect(el.querySelector('header a.home')!.getAttribute('href')).toBe('/');
  });

  it.each([
    ['helper', ['/', '/datasets', '/training', '/models', '/support', '/profile']],
    ['annotator', ['/', '/labeling', '/labeling/history', '/support', '/profile']],
    ['support', ['/', '/support-queue', '/admin/users', '/profile']],
  ])('shows a person with the role %s only its pages', async (role, expected) => {
    auth.isAuthenticated.set(true);
    auth.roles.set([role]);
    const { el } = await render();
    expect(pages(el)).toEqual(expected);
  });

  it('leads one level up in the left corner of every page but the home page', async () => {
    auth.isAuthenticated.set(true);
    auth.roles.set(['user']);
    const { el, fixture } = await render();
    const go = async (url: string) => {
      await TestBed.inject(Router).navigateByUrl(url);
      await fixture.whenStable();
      const up = el.querySelector('a.back');
      return up && [up.getAttribute('aria-label'), up.getAttribute('href')];
    };
    expect(await go('/')).toBeNull();
    expect(await go('/device')).toEqual(['Назад: Головна сторінка', '/']);
    expect(el.querySelector('header a:not(.skip-link)')).toBe(el.querySelector('a.back'));
    expect(await go('/device/model/items')).toEqual(['Назад: Моя модель', '/device/model']);
    auth.roles.set(['helper']);
    expect(await go('/datasets/new')).toEqual(['Назад: Датасети', '/datasets']);
    expect(await go('/datasets')).toBeNull();
  });

  it('shows in the menu where the person is', async () => {
    auth.isAuthenticated.set(true);
    auth.roles.set(['helper']);
    const { el, fixture } = await render();
    const datasets = el.querySelector('nav a[href="/datasets"]')!;
    for (const [url, current] of [
      ['/datasets', 'page'],
      ['/datasets/new', 'true'],
    ]) {
      await TestBed.inject(Router).navigateByUrl(url);
      await fixture.whenStable();
      expect(datasets.getAttribute('aria-current')).toBe(current);
    }
  });

  it('reads the screen again with a button and shows the keys while it reads', async () => {
    const { el, fixture } = await render();
    expect(el.querySelector('footer .again')).toBeNull();
    narrator.on.set(true);
    fixture.detectChanges();
    expect(el.querySelector('footer .keys')!.textContent).toContain('Enter');
    el.querySelector<HTMLButtonElement>('footer .again')!.click();
    expect(assistant.readAgain).toHaveBeenCalledTimes(1);
  });

  it('leaves Escape to "back" and stops with Control where the site reads itself', async () => {
    await render();
    const press = (key: string) =>
      document.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: key === 'Control' }));
    press('Control');
    expect(assistant.hush).not.toHaveBeenCalled();
    narrator.on.set(true);
    press('Escape');
    expect(assistant.hush).not.toHaveBeenCalled();
    press('Control');
    expect(assistant.hush).toHaveBeenCalledTimes(1);
    voice.notice.set(true);
    press('Escape');
    expect(assistant.hush).toHaveBeenCalledTimes(2);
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

    const elsewhere = el.querySelector<HTMLElement>('a.skip-link')!;
    elsewhere.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.activeElement).toBe(elsewhere);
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
