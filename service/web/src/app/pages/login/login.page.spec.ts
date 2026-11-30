import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { LoginPage } from './login.page';
import { AuthService } from '../../core/auth/auth.service';
import { translocoTesting } from '../../../testing/i18n';

describe('LoginPage', () => {
  const auth = { login: vi.fn(), resendConfirmation: vi.fn() };

  async function setup(returnUrl?: string) {
    auth.login.mockReset();
    auth.resendConfirmation.mockReset();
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

  it('explains an unconfirmed email and can resend the letter', async () => {
    const { fixture, el } = await setup();
    auth.login.mockRejectedValue(
      new HttpErrorResponse({ status: 403, error: { code: 'EmailNotConfirmed' } }),
    );
    auth.resendConfirmation.mockResolvedValue(undefined);
    fill(el, 'email', 'olena@example.com');
    fill(el, 'password', 'Secret123');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('ще не підтверджено');

    el.querySelector<HTMLButtonElement>('button.resend')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(auth.resendConfirmation).toHaveBeenCalledWith('olena@example.com');
    expect(el.querySelector('[role="status"]')?.textContent).toContain('надіслали');
  });
});
