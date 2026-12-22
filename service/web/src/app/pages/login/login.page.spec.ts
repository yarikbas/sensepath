import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { LoginPage } from './login.page';
import { AuthService } from '../../core/auth/auth.service';
import { translocoTesting } from '../../../testing/i18n';

describe('LoginPage', () => {
  const auth = { login: vi.fn(), sendLink: vi.fn() };

  async function setup(returnUrl?: string) {
    auth.login.mockReset();
    auth.sendLink.mockReset();
    await TestBed.configureTestingModule({
      imports: [LoginPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap: convertToParamMap(returnUrl ? { returnUrl } : {}) },
          },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(LoginPage);
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement, router };
  }

  function fill(el: HTMLElement, name: string, value: string) {
    const input = el.querySelector<HTMLInputElement>(`input[formControlName="${name}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  it('has labelled fields and a heading for screen readers', async () => {
    const { el } = await setup();
    expect(el.querySelector('h1')?.textContent).toContain('Вхід');
    expect(el.querySelector('input[type="email"]')?.getAttribute('autocomplete')).toBe('email');
    expect(el.querySelector('input[type="password"]')?.getAttribute('autocomplete')).toBe(
      'current-password',
    );
  });

  it('does not submit an empty form and moves focus to the first invalid field', async () => {
    const { fixture, el } = await setup();
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(auth.login).not.toHaveBeenCalled();
    expect(document.activeElement?.getAttribute('formControlName')).toBe('email');
  });

  it('logs in and returns to the requested page', async () => {
    const { fixture, el, router } = await setup('/profile');
    auth.login.mockResolvedValue(undefined);
    fill(el, 'email', 'olena@example.com');
    fill(el, 'password', 'Secret123');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(auth.login).toHaveBeenCalledWith('olena@example.com', 'Secret123');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/profile');
  });

  it('ignores external return URLs', async () => {
    const { fixture, el, router } = await setup('https://evil.example');
    auth.login.mockResolvedValue(undefined);
    fill(el, 'email', 'olena@example.com');
    fill(el, 'password', 'Secret123');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/');
  });

  it('tells a blocked person that the password is right but the access is closed', async () => {
    const { fixture, el } = await setup();
    auth.login.mockRejectedValue(new HttpErrorResponse({ status: 403 }));
    fill(el, 'email', 'olena@example.com');
    fill(el, 'password', 'Secret123');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('заблокував адміністратор');
  });

  it('shows an alert for wrong credentials', async () => {
    const { fixture, el } = await setup();
    auth.login.mockRejectedValue(new HttpErrorResponse({ status: 401 }));
    fill(el, 'email', 'olena@example.com');
    fill(el, 'password', 'wrong');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Неправильна пошта або пароль',
    );
  });

  it('says so when there were too many attempts instead of blaming the password', async () => {
    const { fixture, el } = await setup();
    auth.login.mockRejectedValue(new HttpErrorResponse({ status: 429 }));
    fill(el, 'email', 'olena@example.com');
    fill(el, 'password', 'Secret123');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Забагато спроб');
  });

  it('sends a link to someone without a password or with a forgotten one', async () => {
    const { fixture, el } = await setup();
    auth.sendLink.mockResolvedValue(undefined);
    const button = el.querySelector<HTMLButtonElement>('button.send-link')!;

    button.click();
    await fixture.whenStable();
    expect(auth.sendLink).not.toHaveBeenCalled();
    expect(document.activeElement?.getAttribute('formControlName')).toBe('email');

    fill(el, 'email', 'olena@example.com');
    button.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(auth.sendLink).toHaveBeenCalledWith('olena@example.com');
    expect(el.querySelector('[role="status"]')?.textContent).toContain('olena@example.com');
  });

  it('does not pretend that a letter was sent when the service is down', async () => {
    const { fixture, el } = await setup();
    auth.sendLink.mockRejectedValue(new HttpErrorResponse({ status: 503 }));
    fill(el, 'email', 'olena@example.com');
    el.querySelector<HTMLButtonElement>('button.send-link')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[role="status"]')).toBeNull();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('недоступний');
  });

  it.each(['button[type="submit"]', 'button.send-link'])(
    'keeps the keyboard focus on %s while the answer is on its way, and asks once',
    async (selector) => {
      const { fixture, el } = await setup();
      document.body.append(el);
      let refuse: (e: unknown) => void = () => undefined;
      const answer = new Promise<void>((_, reject) => (refuse = reject));
      auth.login.mockReturnValue(answer);
      auth.sendLink.mockReturnValue(answer);
      fill(el, 'email', 'olena@example.com');
      fill(el, 'password', 'wrong');
      const button = el.querySelector<HTMLButtonElement>(selector)!;

      button.focus();
      button.click();
      fixture.detectChanges();
      // A really disabled button would lose the focus in a browser.
      expect(button.disabled).toBe(false);
      expect(button.getAttribute('aria-disabled')).toBe('true');
      button.click();
      refuse(new HttpErrorResponse({ status: 401 }));
      await fixture.whenStable();

      expect(auth.login.mock.calls.length + auth.sendLink.mock.calls.length).toBe(1);
      expect(document.activeElement).toBe(button);
      el.remove();
    },
  );
});
