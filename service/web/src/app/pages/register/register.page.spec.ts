import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { RegisterPage } from './register.page';
import { AuthService } from '../../core/auth/auth.service';
import { translocoTesting } from '../../../testing/i18n';

describe('RegisterPage', () => {
  const auth = { register: vi.fn() };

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
    };
    const accept = () => el.querySelector<HTMLInputElement>('mat-checkbox input')!.click();
    const submit = async () => {
      el.querySelector('form')!.dispatchEvent(new Event('submit'));
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { el, router, fillValid, accept, submit };
  }

  it('requires accepting the "not a medical device" disclaimer', async () => {
    const { el, fillValid, submit } = await setup();
    fillValid();
    await submit();
    expect(auth.register).not.toHaveBeenCalled();
    expect(el.textContent).toContain('не є медичним виробом');
  });

  it('registers with Ukrainian as preferred language and goes on to the spoken password', async () => {
    const { router, fillValid, accept, submit } = await setup();
    auth.register.mockResolvedValue(undefined);
    fillValid();
    accept();
    await submit();
    expect(auth.register).toHaveBeenCalledWith({
      displayName: 'Олена',
      email: 'olena@example.com',
      preferredLanguage: 'uk',
    });
    expect(router.navigateByUrl).toHaveBeenCalledWith('/confirm');
  });

  it('shows the reasons the server gave', async () => {
    const { el, fillValid, accept, submit } = await setup();
    auth.register.mockRejectedValue(
      new HttpErrorResponse({
        status: 400,
        error: { errors: { registration: ['InvalidUserName'] } },
      }),
    );
    fillValid();
    accept();
    await submit();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('InvalidUserName');
  });

  it('keeps the button focusable while it waits, and registers once', async () => {
    const { el, fillValid, accept, submit } = await setup();
    let done: () => void = () => undefined;
    auth.register.mockReturnValue(new Promise<void>((r) => (done = r)));
    fillValid();
    accept();
    await submit();
    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
    await submit();
    expect(auth.register).toHaveBeenCalledTimes(1);
    done();
  });
});
