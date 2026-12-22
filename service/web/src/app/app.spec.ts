import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { App } from './app';
import { AuthService } from './core/auth/auth.service';
import { VoiceControlService } from './core/voice/voice-control.service';
import { translocoTesting } from '../testing/i18n';

describe('App shell', () => {
  const auth = {
    isAuthenticated: signal(false),
    user: signal(null),
    roles: signal<string[]>([]),
    hasAnyRole: (roles: string[]) => roles.some((r) => auth.roles().includes(r)),
    logout: vi.fn(async () => undefined),
  };
  const voice = { active: signal(false), toggle: vi.fn() };

  async function render() {
    await TestBed.configureTestingModule({
      imports: [App, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: VoiceControlService, useValue: voice },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    auth.isAuthenticated.set(false);
    auth.roles.set([]);
    voice.toggle.mockClear();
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

  it('shows profile and logout to signed-in people', async () => {
    auth.isAuthenticated.set(true);
    const { el } = await render();
    const nav = el.querySelector('nav')!.textContent!;
    expect(nav).toContain('Профіль');
    expect(el.querySelector('nav a[href="/training"]')?.textContent).toContain('Навчання');
    expect(el.querySelector('nav a[href="/models"]')?.textContent).toContain('Моделі');
    expect(el.querySelector('nav a[href="/settings"]')?.textContent).toContain('Налаштування');
    expect(el.querySelector('nav a[href="/devices"]')?.textContent).toContain('Пристрої');
    expect(el.querySelector('nav a[href="/packages"]')?.textContent).toContain('Пакети');
    expect(el.querySelector('nav a[href="/billing"]')?.textContent).toContain('Підписка');
    expect(nav).not.toContain('Перевірка');
    expect(el.textContent).toContain('Вийти');
  });

  it('shows the review queue to admins only', async () => {
    auth.isAuthenticated.set(true);
    auth.roles.set(['admin']);
    const { el } = await render();
    expect(el.querySelector('nav a[href="/review"]')?.textContent).toContain('Перевірка');
  });

  it('toggles voice control with the button and with Alt+V', async () => {
    const { el } = await render();
    const button = el.querySelector<HTMLButtonElement>('button.voice-toggle')!;
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.getAttribute('aria-label')).toBe('Увімкнути голосове керування');
    button.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', altKey: true }));
    expect(voice.toggle).toHaveBeenCalledTimes(2);
  });
});
