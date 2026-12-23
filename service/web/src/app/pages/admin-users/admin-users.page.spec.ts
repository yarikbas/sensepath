import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { AdminUsersPage } from './admin-users.page';
import { AdminApi } from '../../core/admin/admin-api';
import { AuthService } from '../../core/auth/auth.service';
import { Confirm } from '../../core/ui/confirm';
import { USERS } from '../../../testing/admin';
import { translocoTesting } from '../../../testing/i18n';
import { later } from '../../../testing/later';

describe('AdminUsersPage', () => {
  const api = { users: vi.fn(), setRoles: vi.fn(), setBlocked: vi.fn() };
  const auth = { hasAnyRole: vi.fn(), user: () => ({ id: 'u2' }), reloadRoles: vi.fn() };

  const confirm = { ask: vi.fn() };

  async function setup(admin = true, page = USERS) {
    Object.values(api).forEach((f) => f.mockReset());
    confirm.ask.mockReset().mockResolvedValue(true);
    auth.hasAnyRole.mockReturnValue(admin);
    api.users.mockResolvedValue(page);
    await TestBed.configureTestingModule({
      imports: [AdminUsersPage, translocoTesting()],
      providers: [
        { provide: AdminApi, useValue: api },
        { provide: AuthService, useValue: auth },
        { provide: Confirm, useValue: confirm },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminUsersPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('lists users with their roles', async () => {
    const { el } = await setup();
    expect(api.users).toHaveBeenCalledWith('', 1);
    const rows = el.querySelectorAll('tbody tr');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('olena@example.com');
    const adminBox = rows[1].querySelector<HTMLInputElement>('input[value=admin]')!;
    expect(adminBox.checked).toBe(true);
  });

  it('does not let an admin give up the own admin role', async () => {
    const { el } = await setup();
    const adminBoxes = el.querySelectorAll<HTMLInputElement>('input[value=admin]');
    expect([...adminBoxes].map((box) => box.disabled)).toEqual([false, true]);
  });

  it('searches', async () => {
    const { fixture, el } = await setup();
    const input = el.querySelector<HTMLInputElement>('#search')!;
    input.value = 'ole';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('form.search')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(api.users).toHaveBeenLastCalledWith('ole', 1);
  });

  it('shows the answer to the last search, also when an earlier one comes later', async () => {
    const { fixture, el } = await setup();
    const slow = later<typeof USERS>();
    api.users
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce({ ...USERS, items: USERS.items.slice(1), total: 1 });
    const form = el.querySelector<HTMLFormElement>('form.search')!;
    form.dispatchEvent(new Event('submit'));
    form.dispatchEvent(new Event('submit'));
    slow.resolve(USERS);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelectorAll('tbody tr').length).toBe(1);
  });

  it('lets an admin change roles and save them', async () => {
    const { fixture, el } = await setup();
    api.setRoles.mockResolvedValue(undefined);
    const row = el.querySelectorAll('tbody tr')[0];
    const box = row.querySelector<HTMLInputElement>('input[value=support]')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    row.querySelector<HTMLButtonElement>('button.save')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.setRoles).toHaveBeenCalledWith('u1', ['user', 'support']);
    expect(el.querySelector('[role=status]')?.textContent).toContain('Ролі збережено');
  });

  it('offers every role, and after a change of the own ones updates the menu', async () => {
    auth.reloadRoles.mockClear();
    api.setRoles.mockResolvedValue(undefined);
    const { fixture, el } = await setup();
    const rows = el.querySelectorAll('tbody tr');
    const values = [...rows[0].querySelectorAll<HTMLInputElement>('input')].map((b) => b.value);
    expect(values).toEqual(['user', 'helper', 'annotator', 'support', 'admin']);

    const add = async (row: Element) => {
      const box = row.querySelector<HTMLInputElement>('input[value=helper]')!;
      box.checked = true;
      box.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      row.querySelector<HTMLButtonElement>('button.save')!.click();
      await fixture.whenStable();
    };
    await add(rows[0]);
    expect(auth.reloadRoles).not.toHaveBeenCalled();
    await add(rows[1]);
    expect(auth.reloadRoles).toHaveBeenCalledOnce();
  });

  it('blocks a person and takes the block back', async () => {
    const { fixture, el } = await setup();
    api.setBlocked.mockResolvedValue(undefined);
    const row = el.querySelectorAll('tbody tr')[0];
    const button = () => row.querySelector<HTMLButtonElement>('button.block')!;
    expect(button().getAttribute('aria-label')).toBe('Заблокувати: Олена');
    expect(row.textContent).not.toContain('Заблоковано');

    button().click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(api.setBlocked).toHaveBeenLastCalledWith('u1', true);
    expect(row.textContent).toContain('Заблоковано');
    expect(el.querySelector('[role=status]')?.textContent).toContain('Олена: доступ заблоковано');

    button().click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(api.setBlocked).toHaveBeenLastCalledWith('u1', false);
    // Taking the block back needs no question.
    expect(confirm.ask).toHaveBeenCalledTimes(1);
    expect(row.textContent).not.toContain('Заблоковано');
    expect(el.querySelector('[role=status]')?.textContent).toContain('Олена: доступ відновлено');
  });

  it('blocks nobody when the admin says no', async () => {
    const { fixture, el } = await setup();
    confirm.ask.mockResolvedValue(false);
    el.querySelector<HTMLButtonElement>('button.block')!.click();
    await fixture.whenStable();
    expect(api.setBlocked).not.toHaveBeenCalled();
  });

  it('does not offer to block the own account', async () => {
    const { el } = await setup();
    const rows = el.querySelectorAll('tbody tr');
    expect(rows[0].querySelector('button.block')).not.toBeNull();
    expect(rows[1].querySelector('button.block')).toBeNull();
  });

  it('says when the block did not work', async () => {
    const { fixture, el } = await setup();
    api.setBlocked.mockRejectedValue(new HttpErrorResponse({ status: 404 }));
    el.querySelector<HTMLButtonElement>('button.block')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Не вдалося змінити доступ');
  });

  it('shows an error when saving fails', async () => {
    const { fixture, el } = await setup();
    api.setRoles.mockRejectedValue(new HttpErrorResponse({ status: 400 }));
    el.querySelectorAll('tbody tr')[0].querySelector<HTMLButtonElement>('button.save')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')).not.toBeNull();
  });

  it('shows roles read-only to support', async () => {
    const { el } = await setup(false);
    expect(el.querySelector('button.save')).toBeNull();
    expect(el.querySelector('button.block')).toBeNull();
    expect(el.querySelector<HTMLInputElement>('input[value=admin]')!.disabled).toBe(true);
  });

  it('pages through users', async () => {
    const { fixture, el } = await setup(true, { ...USERS, total: 45 });
    el.querySelector<HTMLButtonElement>('button.next')!.click();
    await fixture.whenStable();
    expect(api.users).toHaveBeenLastCalledWith('', 2);
  });
});
