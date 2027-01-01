import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { RegisterPage } from './register.page';
import { AuthService } from '../../core/auth/auth.service';
import { translocoTesting } from '../../../testing/i18n';
import { sendForm } from '../../../testing/steps';

describe('RegisterPage', () => {
  const auth = { mode: () => null, register: vi.fn() };

  async function setup() {
    auth.register.mockReset();
    await TestBed.configureTestingModule({
      imports: [RegisterPage, translocoTesting()],
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
    }).compileComponents();
    const fixture = TestBed.createComponent(RegisterPage);
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const fill = (name: string, value: string) => {
      const input = el.querySelector<HTMLInputElement>(`input[formControlName="${name}"]`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    const fillValid = () => {
      fill('displayName', 'Олена');
      fill('email', 'olena@example.com');
      fill('password', 'Secret123');
    };
    const submit = () => sendForm(fixture);
    const settled = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { settled, el, router, fill, fillValid, submit };
  }

  it('asks one question at a time', async () => {
    const { settled, el, fill, submit } = await setup();
    const shown = () =>
      [...el.querySelectorAll<HTMLElement>('[appPart]')]
        .filter((part) => !part.hidden)
        .map((part) => part.getAttribute('appPart'));
    await submit();
    expect(shown()).toEqual(['name']);
    expect(el.querySelector('mat-error')?.textContent).toContain("Обов'язкове");
    fill('displayName', 'Олена');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settled();
    expect(shown()).toEqual(['email']);
    // Nobody has answered this one yet.
    expect(el.querySelector('mat-error')).toBeNull();
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('registers only with the button that agrees to the "not a medical device" text', async () => {
    const { el, fillValid, submit } = await setup();
    auth.register.mockImplementation(async () => {
      expect(el.querySelector<HTMLElement>('[appPart=disclaimer]')!.hidden).toBe(false);
      expect(el.querySelector('.disclaimer')!.textContent).toContain('не є медичним виробом');
      expect(el.querySelector('button[type=submit]')!.textContent).toContain('Погоджуюся');
    });
    fillValid();
    await submit();
    expect(auth.register).toHaveBeenCalledTimes(1);
  });

  it('registers with Ukrainian as preferred language and goes on to the spoken password', async () => {
    const { router, fillValid, submit } = await setup();
    auth.register.mockResolvedValue(undefined);
    fillValid();
    await submit();
    expect(auth.register).toHaveBeenCalledWith({
      displayName: 'Олена',
      email: 'olena@example.com',
      preferredLanguage: 'uk',
      password: 'Secret123',
    });
    expect(router.navigateByUrl).toHaveBeenCalledWith('/confirm');
  });

  const refused = (errors: Record<string, string[]>) =>
    new HttpErrorResponse({ status: 400, error: { errors } });

  it('names the password rule that the server found broken, not all of them', async () => {
    const { el, fillValid, submit } = await setup();
    auth.register.mockRejectedValue(refused({ registration: ['PasswordRequiresDigit'] }));
    fillValid();
    await submit();
    const said = el.querySelector('mat-error')?.textContent;
    expect(said).toContain('цифра');
    expect(said).not.toContain('8 символів');
    // The field says it; the same above the form would be read twice and stay on other questions.
    expect(el.querySelector('.form-error')).toBeNull();
  });

  it('does not let a name of spaces or a weak password go on to the next question', async () => {
    const { el, fill, fillValid, submit, settled } = await setup();
    fillValid();
    fill('displayName', '   ');
    await submit();
    expect(el.querySelector('mat-error')?.textContent).toContain("Обов'язкове");
    fill('displayName', 'Олена');
    fill('password', 'secret1');
    for (let i = 0; i < 4; i++) {
      el.querySelector('form')!.dispatchEvent(new Event('submit'));
      await settled();
    }
    expect(el.querySelector<HTMLElement>('[appPart=password]')!.hidden).toBe(false);
    const said = el.querySelector('mat-error')?.textContent;
    expect(said).toContain('велика латинська літера');
    expect(said).not.toContain('цифра');
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('never reads out the codes of the server', async () => {
    const { el, fillValid, submit } = await setup();
    auth.register.mockRejectedValue(refused({ registration: ['SomethingElse'] }));
    fillValid();
    await submit();
    const said = el.querySelector('.form-error')?.textContent;
    expect(said).toContain('Не вдалося зареєструватися');
    expect(said).not.toContain('SomethingElse');
  });

  it('keeps the button focusable while it waits, and registers once', async () => {
    const { el, fillValid, submit } = await setup();
    let done: () => void = () => undefined;
    auth.register.mockReturnValue(new Promise<void>((r) => (done = r)));
    fillValid();
    await submit();
    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
    await submit();
    expect(auth.register).toHaveBeenCalledTimes(1);
    done();
  });
});
