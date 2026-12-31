import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { SetPasswordPage } from './set-password.page';
import { AuthService } from '../../core/auth/auth.service';
import { Letter, SentLetter } from '../../core/auth/letter';
import { translocoTesting } from '../../../testing/i18n';
import { sendForm } from '../../../testing/steps';

describe('SetPasswordPage', () => {
  const auth = {
    mode: () => null,
    setPassword: vi.fn(),
    askForCode: vi.fn(),
    user: signal<unknown>(null),
  };
  const LETTER: SentLetter = {
    codeId: 'c1',
    email: 'olena@example.com',
    sentAt: 0,
    purpose: 'password',
  };
  const sent = signal<SentLetter | null>(null);

  async function setup(letter: SentLetter | null = LETTER) {
    auth.setPassword.mockReset();
    auth.askForCode.mockReset().mockImplementation(async () => sent.set(LETTER));
    sent.set(letter);
    TestBed.configureTestingModule({
      imports: [SetPasswordPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: Letter, useValue: { sent, expired: signal(false) } },
      ],
    });
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(SetPasswordPage);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const send = () => sendForm(fixture);
    const submit = async (password: string, code = 'яблуко море літак') => {
      const [words, secret] = el.querySelectorAll('input');
      words.value = code;
      secret.value = password;
      [words, secret].forEach((i) => i.dispatchEvent(new Event('input')));
      await send();
    };
    return { el, router, submit, send };
  }

  const refuse = (errors: Record<string, string[]>) =>
    auth.setPassword.mockRejectedValue(new HttpErrorResponse({ status: 400, error: { errors } }));

  it('first sends a letter to the address of the person', async () => {
    auth.user.set({ email: 'olena@example.com' });
    const { el, send } = await setup(null);
    document.body.append(el);
    expect(el.querySelector<HTMLInputElement>('input[type="email"]')!.value).toBe(
      'olena@example.com',
    );
    await send();
    expect(auth.askForCode).toHaveBeenCalledWith('olena@example.com');
    expect(el.querySelector('input[type="password"]')).not.toBeNull();
    // The words can be typed at once, and the field is read together with where the letter went.
    expect(document.activeElement).toBe(el.querySelector('app-spoken-code input'));
    expect(el.querySelector('#letter-sent')!.textContent).toContain('У темі листа три слова');
    el.remove();
    auth.user.set(null);
  });

  it('asks a guest for the address', async () => {
    const { send } = await setup(null);
    await send();
    expect(auth.askForCode).not.toHaveBeenCalled();
  });

  it('saves the password and asks the person to log in', async () => {
    const { router, submit } = await setup();
    auth.setPassword.mockResolvedValue(undefined);
    await submit('Secret123');
    expect(auth.setPassword).toHaveBeenCalledWith('яблуко море літак', 'Secret123');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/login');
  });

  it('tells which password rules the server found broken and keeps the form', async () => {
    const { el, submit } = await setup();
    refuse({ password: ['PasswordTooShort', 'PasswordRequiresUpper'] });
    await submit('пароль');
    const error = el.querySelector('mat-error')?.textContent;
    expect(error).toContain('щонайменше 8 символів');
    expect(error).toContain('велика латинська літера');
    expect(document.activeElement).toBe(el.querySelector('input[type="password"]'));
  });

  it('explains wrong words and keeps the password', async () => {
    const { el, submit } = await setup();
    refuse({ code: ['InvalidCode'] });
    await submit('Secret123', 'не ті слова');
    expect(el.querySelector('mat-error')?.textContent).toContain('не збіглися');
    expect(el.querySelector<HTMLInputElement>('input[type="password"]')!.value).toBe('Secret123');
  });

  it('keeps the form when the service is busy', async () => {
    const { el, submit } = await setup();
    auth.setPassword.mockRejectedValue(new HttpErrorResponse({ status: 429 }));
    await submit('Secret123');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Забагато спроб');
    expect(el.querySelector('form')).not.toBeNull();
  });

  it('does not call the server without a password', async () => {
    const { submit } = await setup();
    await submit('');
    expect(auth.setPassword).not.toHaveBeenCalled();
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
