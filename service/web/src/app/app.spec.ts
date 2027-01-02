import { TestBed } from '@angular/core/testing';
import { Back } from './core/screens/back';
import { Router, provideRouter } from '@angular/router';
import { Component, DestroyRef, signal } from '@angular/core';
import { App } from './app';
import { AssistantSwitch } from './core/assistant/assistant-switch';
import { SpaceBar } from './core/assistant/space-bar';
import { AuthService } from './core/auth/auth.service';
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
    unreachable: signal(false),
    roles: signal<string[]>([]),
    mode: () => auth.roles()[0] ?? null,
    hasAnyRole: (roles: string[]) => roles.includes(auth.roles()[0]),
    logout: vi.fn(async () => undefined),
  };
  const news = {
    answers: signal<unknown[]>([]),
    returned: signal<unknown[]>([]),
    all: signal<unknown[]>([]),
    shown: signal(null),
    known: signal(true),
    listed: signal(null),
  };
  const voice = {
    notice: signal(false),
    agree: vi.fn(),
  };
  const assistant = {
    on: signal(false),
    asking: signal<'welcome' | 'microphone' | null>(null),
    howToChoose: 'howToChoose',
    howToWake: 'pressKey',
    blocked: signal(false),
    mute: signal(false),
    offered: signal(true),
    toggle: vi.fn(),
    turnOn: vi.fn(),
    refuse: vi.fn(),
    readWith: vi.fn(),
    accept: vi.fn(),
    howToAllow: 'askMicrophone',
    hush: vi.fn(),
  };
  const pageNarrator = vi.fn(() => ({}));
  const narrator = {
    stop: vi.fn(),
    on: signal(false),
    mode: () => (narrator.on() ? 'all' : 'off'),
    voiceMissing: signal(false),
  };

  async function render() {
    await TestBed.configureTestingModule({
      imports: [App, translocoTesting()],
      providers: [
        provideRouter([
          { path: '', title: 'pages.home', component: Blank },
          { path: 'login', title: 'pages.login', component: Blank },
          { path: 'device', title: 'pages.device', component: Blank },
          { path: 'settings', title: 'pages.settings', component: Blank },
          { path: 'datasets', title: 'pages.datasets', component: Blank },
          { path: 'datasets/new', title: 'pages.datasetNew', component: Blank },
        ]),
        { provide: AuthService, useValue: auth },
        { provide: AssistantSwitch, useValue: assistant },
        { provide: News, useValue: news },
        { provide: VoiceControlService, useValue: voice },
        { provide: Narrator, useValue: narrator },
        { provide: PageNarrator, useFactory: pageNarrator },
        { provide: SpaceBar, useValue: {} },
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
    pageNarrator.mockClear();
    narrator.on.set(false);
    narrator.voiceMissing.set(false);
    [assistant.on, assistant.blocked, assistant.mute].forEach((f) => f.set(false));
    assistant.asking.set(null);
    assistant.offered.set(true);
    vi.clearAllMocks();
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

  it('has no switch of the assistant for those who work without it', async () => {
    auth.isAuthenticated.set(true);
    auth.roles.set(['helper']);
    assistant.offered.set(false);
    const { el } = await render();
    expect(el.querySelector('.assistant-switch')).toBeNull();
  });

  it('does not offer the home page to those who start at their work', async () => {
    auth.isAuthenticated.set(true);
    auth.roles.set(['annotator']);
    const { el } = await render();
    expect(el.querySelector('nav')!.textContent).not.toContain('Головна');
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
    const press = (target: Element, key: string) =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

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
      expect(assistant.accept).toHaveBeenCalledOnce();
      buttons[1].click();
      expect(assistant.refuse).toHaveBeenCalledTimes(1);
    });

    it('goes on with the assistant on 1 and Enter, without it on 2', async () => {
      const { screen } = await welcome();
      expect(document.activeElement).toBe(screen);
      press(screen, 'Enter');
      press(screen, '1');
      expect(assistant.accept).toHaveBeenCalledTimes(2);
      press(screen, '2');
      expect(assistant.refuse).toHaveBeenCalledTimes(1);
      expect(
        [...screen.querySelectorAll('[data-key]')].map((b) => b.getAttribute('data-key')),
      ).toEqual(['1', '2']);

      screen.querySelector<HTMLButtonElement>('button.without')!.focus();
      press(document.activeElement!, 'Enter');
      expect(assistant.accept).toHaveBeenCalledTimes(2);
    });

    it('leaves the digits alone when the choice has been made', async () => {
      const { fixture } = await welcome();
      assistant.asking.set(null);
      await fixture.whenStable();
      press(document.body, '1');
      press(document.body, '2');
      expect(assistant.accept).not.toHaveBeenCalled();
      expect(assistant.refuse).not.toHaveBeenCalled();
    });

    it('opens the site at the title of the page', async () => {
      const { el, fixture } = await welcome();
      el.querySelector('main')!.insertAdjacentHTML('beforeend', '<h1>Чи є у вас акаунт?</h1>');
      assistant.asking.set(null);
      await fixture.whenStable();
      expect(el.querySelector('.welcome')).toBeNull();
      expect(el.querySelector<HTMLElement>('header')!.hidden).toBe(false);
      expect(document.activeElement).toBe(el.querySelector('main h1'));
    });

    it('leaves the focus to the assistant when the person goes on with it', async () => {
      const { el, fixture } = await welcome();
      el.querySelector('main')!.insertAdjacentHTML('beforeend', '<h1>Чи є у вас акаунт?</h1>');
      narrator.on.set(true);
      assistant.asking.set(null);
      await fixture.whenStable();
      expect(document.activeElement).not.toBe(el.querySelector('main h1'));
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
    ['annotator', ['/labeling', '/labeling/history', '/support', '/profile']],
    [
      'support',
      [
        '/support-queue',
        '/support-queue/history',
        '/support-queue/knowledge',
        '/admin/users',
        '/profile',
      ],
    ],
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
    expect(await go('/settings')).toEqual(['Назад: Мій пристрій', '/device']);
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

  it('has no line below the page and tells no keys', async () => {
    const { el } = await render();
    expect(el.querySelector('footer')).toBeNull();
    expect(el.querySelector('[aria-keyshortcuts]')).toBeNull();
  });

  it('uses Escape for back and Control for silence', async () => {
    await render();
    const press = (key: string) =>
      document.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: key === 'Control' }));
    const go = vi.spyOn(TestBed.inject(Back), 'go').mockImplementation(() => {});
    narrator.stop.mockClear();
    press('Escape');
    expect(narrator.stop).toHaveBeenCalledBefore(go);
    expect(go).toHaveBeenCalledOnce();
    expect(assistant.hush).not.toHaveBeenCalled();
    press('Control');
    expect(assistant.hush).toHaveBeenCalledTimes(1);
    narrator.on.set(true);
    press('Control');
    expect(assistant.hush).toHaveBeenCalledTimes(2);
  });

  it('names the mode and leads back when the person left the usual one', async () => {
    auth.isAuthenticated.set(true);
    auth.roles.set(['helper', 'user']);
    const { el, fixture } = await render();
    const link = el.querySelector('a.mode')!;
    expect(link.textContent).toContain('Режим: Помічник');
    expect(link.getAttribute('href')).toBe('/settings/mode');
    // On a phone the menu is a line below it, so it comes first for the Tab key too.
    expect(
      link.compareDocumentPosition(el.querySelector('header nav')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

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

  it('starts reading the pages only when the person has chosen it', async () => {
    const { fixture } = await render();
    expect(pageNarrator).not.toHaveBeenCalled();
    narrator.on.set(true);
    fixture.detectChanges();
    await vi.waitFor(() => expect(pageNarrator).toHaveBeenCalledTimes(1));
  });

  it('says what to do when there is no Ukrainian voice', async () => {
    narrator.voiceMissing.set(true);
    const { el } = await render();
    expect(el.querySelector('.voice-missing')?.textContent).toContain(
      'Перевірте з’єднання з інтернетом',
    );
  });
});
