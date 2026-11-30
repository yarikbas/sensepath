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
      fill('password', 'Secret123');
    };
    const accept = () => el.querySelector<HTMLInputElement>('mat-checkbox input')!.click();
    const submit = async () => {
      el.querySelector('form')!.dispatchEvent(new Event('submit'));
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { fixture, el, router, fillValid, accept, submit, fill };
  }

  it('requires accepting the "not a medical device" disclaimer', async () => {
    const { el, fillValid, submit } = await setup();
    fillValid();
    await submit();
    expect(auth.register).not.toHaveBeenCalled();
    expect(el.textContent).toContain('не є медичним виробом');
  });

  it('rejects weak passwords before calling the server', async () => {
    const { fillValid, fill, accept, submit } = await setup();
    fillValid();
    fill('password', 'short');
    accept();
    await submit();
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('registers with Ukrainian as preferred language and asks to check the mailbox', async () => {
    const { el, router, fillValid, accept, submit } = await setup();
    auth.register.mockResolvedValue(undefined);
    fillValid();
    accept();
    await submit();
    expect(auth.register).toHaveBeenCalledWith({
      displayName: 'Олена',
      email: 'olena@example.com',
      password: 'Secret123',
      preferredLanguage: 'uk',
    });
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(el.querySelector('[role="status"]')?.textContent).toContain('olena@example.com');
    expect(el.querySelector('form')).toBeNull();
  });

  it('shows the reasons the server gave', async () => {
    const { el, fillValid, accept, submit } = await setup();
    auth.register.mockRejectedValue(
      new HttpErrorResponse({
        status: 400,
        error: { errors: { registration: ['DuplicateEmail'] } },
      }),
    );
    fillValid();
    accept();
    await submit();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('DuplicateEmail');
  });
});
