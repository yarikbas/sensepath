import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { SetPasswordPage } from './set-password.page';
import { AuthService } from '../../core/auth/auth.service';
import { translocoTesting } from '../../../testing/i18n';

describe('SetPasswordPage', () => {
  const auth = { setPassword: vi.fn() };

  async function setup(params: Record<string, string> = { userId: 'u1', token: 't1' }) {
    auth.setPassword.mockReset();
    TestBed.configureTestingModule({
      imports: [SetPasswordPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap(params) } },
        },
      ],
    });
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(SetPasswordPage);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const submit = async (password: string) => {
      const input = el.querySelector<HTMLInputElement>('input[type="password"]')!;
      input.value = password;
      input.dispatchEvent(new Event('input'));
      el.querySelector('form')!.dispatchEvent(new Event('submit'));
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { el, router, submit };
  }

  const refuse = (errors: Record<string, string[]>) =>
    auth.setPassword.mockRejectedValue(new HttpErrorResponse({ status: 400, error: { errors } }));

  it('saves the password with the link parameters and goes home', async () => {
    const { router, submit } = await setup();
    auth.setPassword.mockResolvedValue(undefined);
    await submit('Secret123');
    expect(auth.setPassword).toHaveBeenCalledWith('u1', 't1', 'Secret123');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/');
  });

  it('tells which password rules the server found broken and keeps the form', async () => {
    const { el, submit } = await setup();
    refuse({ password: ['PasswordTooShort', 'PasswordRequiresUpper'] });
    await submit('пароль');
    const error = el.querySelector('mat-error')?.textContent;
    expect(error).toContain('щонайменше 8 символів');
    expect(error).toContain('велика латинська літера');
    expect(document.activeElement).toBe(el.querySelector('input'));
  });

  it('explains a used or expired link and leads to a new one', async () => {
    const { el, submit } = await setup();
    refuse({ link: ['InvalidLink'] });
    await submit('Secret123');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('недійсне');
    expect(el.querySelector('a[href="/login"]')).not.toBeNull();
    expect(el.querySelector('form')).toBeNull();
  });

  it('keeps the form when the service is busy', async () => {
    const { el, submit } = await setup();
    auth.setPassword.mockRejectedValue(new HttpErrorResponse({ status: 429 }));
    await submit('Secret123');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Забагато спроб');
    expect(el.querySelector('form')).not.toBeNull();
  });

  it('does not call the server without a password or without link parameters', async () => {
    const { submit } = await setup();
    await submit('');
    expect(auth.setPassword).not.toHaveBeenCalled();

    TestBed.resetTestingModule();
    const { el } = await setup({});
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('keeps the button focusable while it waits, and saves once', async () => {
    const { el, submit } = await setup();
    let done: () => void = () => undefined;
    auth.setPassword.mockReturnValue(new Promise<void>((r) => (done = r)));
    await submit('Secret123');
    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
    await submit('Secret123');
    expect(auth.setPassword).toHaveBeenCalledTimes(1);
    done();
  });
});
