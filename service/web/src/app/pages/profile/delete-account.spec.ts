import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { DeleteAccount } from './delete-account';
import { AuthService } from '../../core/auth/auth.service';
import { translocoTesting } from '../../../testing/i18n';

describe('DeleteAccount', () => {
  const auth = { deleteAccount: vi.fn(), roles: vi.fn() };

  async function setup(admin = false) {
    auth.deleteAccount.mockReset();
    auth.roles.mockReturnValue(admin ? ['user', 'admin'] : ['user']);
    TestBed.configureTestingModule({
      imports: [DeleteAccount, translocoTesting()],
      providers: [{ provide: AuthService, useValue: auth }],
    });
    const fixture = TestBed.createComponent(DeleteAccount);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    };
    const click = async (selector: string) => {
      el.querySelector<HTMLButtonElement>(selector)!.click();
      await settle();
    };
    const submit = async (password: string) => {
      const input = el.querySelector<HTMLInputElement>('input[type="password"]')!;
      input.value = password;
      input.dispatchEvent(new Event('input'));
      el.querySelector('form')!.dispatchEvent(new Event('submit'));
      await settle();
    };
    await settle();
    return { el, click, submit };
  }

  it('says what goes, then asks for the password before anything is deleted', async () => {
    const { el, click, submit } = await setup();
    expect(el.textContent).toContain('фото');
    expect(el.querySelector('form')).toBeNull();

    await click('button.open');
    expect(document.activeElement).toBe(el.querySelector('input[type="password"]'));
    await submit('');
    expect(el.querySelector('mat-error')?.textContent).toContain("Обов'язкове поле");
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });

  it('deletes the account and says so on the same page', async () => {
    const { el, click, submit } = await setup();
    auth.deleteAccount.mockResolvedValue(undefined);
    await click('button.open');
    await submit('Secret123');
    expect(auth.deleteAccount).toHaveBeenCalledWith('Secret123');
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Акаунт видалено');
    expect(el.querySelector('button')).toBeNull();
  });

  it('explains a wrong password and keeps the form', async () => {
    const { el, click, submit } = await setup();
    auth.deleteAccount.mockRejectedValue(new HttpErrorResponse({ status: 400 }));
    await click('button.open');
    await submit('Wrong123');
    expect(el.querySelector('mat-error')?.textContent).toContain('Неправильний пароль');
    expect(document.activeElement).toBe(el.querySelector('input'));
  });

  it('explains an unreachable server; cancel closes the form', async () => {
    const { el, click, submit } = await setup();
    auth.deleteAccount.mockRejectedValue(new HttpErrorResponse({ status: 503 }));
    await click('button.open');
    await submit('Secret123');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('тимчасово недоступний');
    await click('button.cancel');
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('tells an admin to hand the role over first', async () => {
    const { el } = await setup(true);
    expect(el.textContent).toContain('роль адміністратора');
    expect(el.querySelector('button.open')).toBeNull();
  });

  it('ties what will be lost to the button, for those who hear only the button', async () => {
    const { el } = await setup();
    const ids = el.querySelector('button.open')!.getAttribute('aria-describedby')!.split(' ');
    expect(ids.map((id) => el.querySelector(`#${id}`)?.textContent?.trim()).every(Boolean)).toBe(
      true,
    );
  });
});
