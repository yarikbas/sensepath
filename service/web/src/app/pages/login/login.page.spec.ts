import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { LoginPage } from './login.page';
import { AuthService } from '../../core/auth/auth.service';
import { translocoTesting } from '../../../testing/i18n';
import { sendForm } from '../../../testing/steps';

describe('LoginPage', () => {
  const auth = { mode: () => null, login: vi.fn() };

  async function setup(returnUrl?: string) {
    auth.login.mockReset();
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
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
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

  it('starts confirmation and preserves the requested page', async () => {
    const { fixture, el, router } = await setup('/profile');
    auth.login.mockResolvedValue(undefined);
    fill(el, 'email', 'olena@example.com');
    fill(el, 'password', 'Secret123');
    await sendForm(fixture);
    expect(auth.login).toHaveBeenCalledWith('olena@example.com', 'Secret123');
    expect(router.navigate).toHaveBeenCalledWith(['/confirm'], {
      queryParams: { returnUrl: '/profile' },
    });
  });

  it('tells a blocked person that the password is right but the access is closed', async () => {
    const { fixture, el } = await setup();
    auth.login.mockRejectedValue(new HttpErrorResponse({ status: 403 }));
    fill(el, 'email', 'olena@example.com');
    fill(el, 'password', 'Secret123');
    await sendForm(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('заблокував адміністратор');
  });

  it('asks for the password also when Enter comes before that question is on the screen', async () => {
    const { fixture, el } = await setup();
    fill(el, 'email', 'olena@example.com');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(auth.login).not.toHaveBeenCalled();
    expect(el.querySelector<HTMLElement>('#part-password')?.hidden).toBe(false);
    expect(document.activeElement?.getAttribute('formControlName')).toBe('password');
  });

  it('shows an alert for wrong credentials', async () => {
    const { fixture, el } = await setup();
    auth.login.mockRejectedValue(new HttpErrorResponse({ status: 401 }));
    fill(el, 'email', 'olena@example.com');
    fill(el, 'password', 'wrong');
    await sendForm(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Неправильна пошта або пароль',
    );
  });

  it('says so when there were too many attempts instead of blaming the password', async () => {
    const { fixture, el } = await setup();
    auth.login.mockRejectedValue(new HttpErrorResponse({ status: 429 }));
    fill(el, 'email', 'olena@example.com');
    fill(el, 'password', 'Secret123');
    await sendForm(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Забагато спроб');
  });

  it('requires a password and offers a recovery link', async () => {
    const { fixture, el } = await setup();
    expect(el.querySelector('a[href="/set-password"]')).not.toBeNull();
    fill(el, 'email', 'olena@example.com');
    await sendForm(fixture);
    expect(auth.login).not.toHaveBeenCalled();
    expect(document.activeElement?.getAttribute('formControlName')).toBe('password');
  });

  it('does not pretend that a letter was sent when the service is down', async () => {
    const { fixture, el, router } = await setup();
    auth.login.mockRejectedValue(new HttpErrorResponse({ status: 503 }));
    fill(el, 'email', 'olena@example.com');
    fill(el, 'password', 'Secret123');
    await sendForm(fixture);
    expect(router.navigate).not.toHaveBeenCalledWith(['/confirm'], expect.anything());
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('недоступний');
  });

  it('keeps the keyboard focus while the answer is on its way, and asks once', async () => {
    const { fixture, el } = await setup();
    document.body.append(el);
    let refuse: (e: unknown) => void = () => undefined;
    auth.login.mockReturnValue(new Promise<void>((_, reject) => (refuse = reject)));
    fill(el, 'email', 'olena@example.com');
    fill(el, 'password', 'Secret123');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    const button = el.querySelector<HTMLButtonElement>('button[type="submit"]')!;

    button.focus();
    button.click();
    fixture.detectChanges();
    // A really disabled button would lose the focus in a browser.
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.click();
    refuse(new HttpErrorResponse({ status: 500 }));
    await fixture.whenStable();

    expect(auth.login).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(button);
    el.remove();
  });

  it('leads to the words of the last letter while one waits for them', async () => {
    localStorage.setItem(
      'sensepath.letter',
      JSON.stringify({ codeId: 'c1', email: 'a@b.c', sentAt: Date.now(), purpose: 'login' }),
    );

    const { el } = await setup();

    expect(el.querySelector('a[href^="/confirm"]')?.textContent).toContain('слова з листа');
    localStorage.clear();
  });
});
