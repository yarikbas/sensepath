import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DeleteAccountPage } from './delete-account.page';
import { AuthService } from '../../core/auth/auth.service';
import { Letter, SentLetter } from '../../core/auth/letter';
import { translocoTesting } from '../../../testing/i18n';

describe('DeleteAccountPage', () => {
  const auth = {
    mode: () => null,
    deleteAccount: vi.fn(),
    askForDeletionCode: vi.fn(),
    roles: vi.fn(),
    user: signal({ email: 'olena@example.com' }),
  };
  const sent = signal<SentLetter | null>(null);
  const expired = signal(false);

  async function setup(admin = false) {
    auth.deleteAccount.mockReset().mockResolvedValue(undefined);
    auth.askForDeletionCode.mockReset().mockResolvedValue(undefined);
    auth.roles.mockReturnValue(admin ? ['user', 'admin'] : ['user']);
    sent.set(null);
    expired.set(false);
    TestBed.configureTestingModule({
      imports: [DeleteAccountPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: Letter, useValue: { sent, expired } },
      ],
    });
    const fixture = TestBed.createComponent(DeleteAccountPage);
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
    const submit = async (code: string) => {
      const input = el.querySelector('input')!;
      input.value = code;
      input.dispatchEvent(new Event('input'));
      el.querySelector('form')!.dispatchEvent(new Event('submit'));
      await settle();
    };
    await settle();
    return { el, click, submit, settle };
  }

  afterEach(() => document.querySelectorAll('app-delete-account-page').forEach((e) => e.remove()));

  it('says what goes, then sends words, and deletes nothing without them', async () => {
    const { el, click, submit } = await setup();
    expect(el.textContent).toContain('фото');
    expect(el.querySelector('form')).toBeNull();

    await click('button.open');
    expect(auth.askForDeletionCode).toHaveBeenCalledWith();
    expect(el.querySelector('#letter-sent')?.textContent).toContain('olena@example.com');
    // The words can be typed at once, and the field is read together with where the letter went.
    const field = el.querySelector('app-spoken-code input')!;
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute('aria-describedby')).toContain('letter-sent');
    await submit('');
    expect(el.querySelector('mat-error')?.textContent).toContain("Обов'язкове поле");
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });

  it('deletes the account and says so on the same page', async () => {
    const { el, click, submit } = await setup();
    await click('button.open');
    await submit('яблуко море літак');
    expect(auth.deleteAccount).toHaveBeenCalledWith('яблуко море літак');
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Акаунт видалено');
    expect(el.querySelector('button')).toBeNull();
  });

  it('explains wrong words and keeps the form', async () => {
    const { el, click, submit } = await setup();
    auth.deleteAccount.mockRejectedValue(new HttpErrorResponse({ status: 400 }));
    await click('button.open');
    await submit('не ті слова');
    expect(el.querySelector('mat-error')?.textContent).toContain('не збіглися');
    expect(document.activeElement).toBe(el.querySelector('input'));
  });

  it('explains an unreachable server; cancel closes the form', async () => {
    const { el, click, submit } = await setup();
    auth.deleteAccount.mockRejectedValue(new HttpErrorResponse({ status: 503 }));
    await click('button.open');
    await submit('яблуко море літак');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('тимчасово недоступний');
    await click('button.cancel');
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('asks for no words when the letter could not be sent', async () => {
    const { el, click } = await setup();
    auth.askForDeletionCode.mockRejectedValue(new HttpErrorResponse({ status: 503 }));
    await click('button.open');
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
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

  it('closes the field for the words once they ran out, and says so', async () => {
    const { el, click, settle } = await setup();
    await click('button.open');

    expired.set(true);
    await settle();

    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('button.open')).not.toBeNull();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('15 хвилин');
  });

  it('takes the words of the last letter when no new one may be sent', async () => {
    const { el, click } = await setup();
    sent.set({ codeId: 'd1', email: 'olena@example.com', sentAt: 0, purpose: 'deletion' });
    auth.askForDeletionCode.mockRejectedValue(
      new HttpErrorResponse({ status: 429, error: { code: 'LetterLimit' } }),
    );

    await click('button.open');

    expect(el.querySelector('form')).not.toBeNull();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('останнього листа');
  });
});
