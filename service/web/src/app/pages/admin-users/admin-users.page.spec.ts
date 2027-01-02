import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { AdminUsersPage } from './admin-users.page';
import { AdminApi } from '../../core/admin/admin-api';
import { AdminUser, UserQuery } from '../../core/admin/admin.models';
import { AuthService } from '../../core/auth/auth.service';
import { Confirm } from '../../core/ui/confirm';
import { USERS } from '../../../testing/admin';
import { translocoTesting } from '../../../testing/i18n';
import { later } from '../../../testing/later';

const ASKING: AdminUser = { ...USERS.items[0], annotatorRequest: 'Waiting' };

describe('AdminUsersPage', () => {
  const api = {
    users: vi.fn(),
    setRoles: vi.fn(),
    setBlocked: vi.fn(),
    declineAnnotator: vi.fn(),
  };
  const auth = { hasAnyRole: vi.fn(), user: () => ({ id: 'u2' }), reloadRoles: vi.fn() };
  const confirm = { ask: vi.fn() };

  async function setup({ admin = true, page = USERS, requests = '' } = {}) {
    Object.values(api).forEach((f) => f.mockReset().mockResolvedValue(undefined));
    auth.reloadRoles.mockReset();
    confirm.ask.mockReset().mockResolvedValue(true);
    auth.hasAnyRole.mockReturnValue(admin);
    api.users.mockImplementation(async (q: UserQuery) => {
      const items = page.items.filter((u) => !q.annotatorRequests || u.annotatorRequest);
      return q.annotatorRequests ? { ...page, items, total: items.length } : page;
    });
    TestBed.configureTestingModule({
      imports: [AdminUsersPage, translocoTesting()],
      providers: [
        { provide: AdminApi, useValue: api },
        { provide: AuthService, useValue: auth },
        { provide: Confirm, useValue: confirm },
      ],
    });
    const fixture = TestBed.createComponent(AdminUsersPage);
    fixture.componentRef.setInput('requests', requests);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
    };
    await settle();
    const press = async (selector: string) => {
      el.querySelector<HTMLElement>(selector)!.click();
      await settle();
    };
    const find = (text: string) => {
      el.querySelector<HTMLInputElement>('input[type=search]')!.value = text;
      el.querySelector('form.search')!.dispatchEvent(new Event('submit'));
    };
    return { fixture, el, press, find, settle };
  }

  const card = (el: HTMLElement) => el.querySelector('.card');
  const role = (name: string) => `.card input[value=${name}]`;

  it('lists people and opens the card of the one that is pressed', async () => {
    const { el, press } = await setup();
    const rows = el.querySelectorAll('.list li');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('olena@example.com');
    expect(card(el)).toBeNull();

    await press('[data-user=u1]');
    expect(card(el)!.textContent).toContain('2 листопада');
    expect(el.querySelector<HTMLInputElement>(role('user'))!.checked).toBe(true);
    expect(document.activeElement).toBe(el.querySelector('.card h2'));

    await press('button.close');
    expect(card(el)).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('[data-user=u1]'));
  });

  it('finds a person by e-mail and opens the card when there is only one', async () => {
    const { el, find, settle } = await setup();
    api.users.mockResolvedValue({ ...USERS, items: [USERS.items[0]], total: 1 });
    find('olena@example.com');
    await settle();
    expect(api.users).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: 'olena@example.com', page: 1 }),
    );
    expect(card(el)!.textContent).toContain('Олена');
  });

  it('shows the answer to the last search, also when an earlier one comes later', async () => {
    const { el, find, settle } = await setup();
    const slow = later<typeof USERS>();
    api.users
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce({ ...USERS, items: USERS.items.slice(1), total: 1 });
    find('a');
    find('b');
    slow.resolve(USERS);
    await settle();
    expect(el.querySelectorAll('.list li').length).toBe(1);
  });

  it('gives and takes roles; the own menu follows at once', async () => {
    const { el, press } = await setup();
    await press('[data-user=u1]');
    await press('button.save');
    expect(api.setRoles).not.toHaveBeenCalled(); // nothing has changed

    await press(role('support'));
    await press('button.save');
    expect(api.setRoles).toHaveBeenCalledWith('u1', ['user', 'support']);
    expect(el.querySelector('[role=status]')?.textContent).toContain('Ролі збережено');
    expect(auth.reloadRoles).not.toHaveBeenCalled();

    await press('[data-user=u2]');
    await press(role('helper'));
    await press('button.save');
    expect(auth.reloadRoles).toHaveBeenCalledOnce();
  });

  it('does not let an admin give up the own admin role or block themselves', async () => {
    const { el, press } = await setup();
    await press('[data-user=u2]');
    expect(el.querySelector<HTMLInputElement>(role('admin'))!.disabled).toBe(true);
    expect(el.querySelector('button.block')).toBeNull();
  });

  it('shows from the overview those who ask to become annotators, and says yes', async () => {
    const { el, press } = await setup({
      page: { ...USERS, items: [ASKING, USERS.items[1]] },
      requests: 'true',
    });
    expect(el.querySelectorAll('.list li').length).toBe(1);
    expect(el.querySelector('button.requests')!.textContent).toContain('1');

    await press('[data-user=u1]');
    await press('button.allow');
    expect(api.setRoles).toHaveBeenCalledWith('u1', ['user', 'annotator']);
    expect(el.querySelector('.request')).toBeNull();
    expect(el.querySelector<HTMLInputElement>(role('annotator'))!.checked).toBe(true);
  });

  it('says no', async () => {
    const { el, press } = await setup({ page: { ...USERS, items: [ASKING] } });
    await press('[data-user=u1]');
    await press('button.decline');
    expect(api.declineAnnotator).toHaveBeenCalledWith('u1');
    expect(el.querySelector('.request')).toBeNull();
    expect(el.querySelector('[role=status]')!.textContent).toContain('відмовлено');
  });

  it('blocks only after a question, and takes the block back without one', async () => {
    const { el, press } = await setup();
    await press('[data-user=u1]');
    confirm.ask.mockResolvedValue(false);
    await press('button.block');
    expect(api.setBlocked).not.toHaveBeenCalled();

    confirm.ask.mockResolvedValue(true);
    await press('button.block');
    expect(api.setBlocked).toHaveBeenLastCalledWith('u1', true);
    expect(el.querySelector('[data-user=u1]')!.textContent).toContain('Заблоковано');

    await press('button.unblock');
    expect(api.setBlocked).toHaveBeenLastCalledWith('u1', false);
    expect(confirm.ask).toHaveBeenCalledTimes(2);
  });

  it('does not leave a person without any role', async () => {
    const { el, press } = await setup();
    await press('[data-user=u1]');
    await press(role('user'));
    await press('button.save');
    expect(api.setRoles).not.toHaveBeenCalled();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('хоча б одну роль');
  });

  it('tells who has lost the admin role meanwhile', async () => {
    const { el, press } = await setup();
    await press('[data-user=u1]');
    api.setRoles.mockRejectedValue(new HttpErrorResponse({ status: 403 }));
    await press(role('support'));
    await press('button.save');
    expect(el.querySelector('[role=alert]')?.textContent).toContain('вже не адміністратор');
  });

  it('says when it did not work', async () => {
    const { el, press } = await setup();
    await press('[data-user=u1]');
    api.setBlocked.mockRejectedValue(new HttpErrorResponse({ status: 404 }));
    await press('button.block');
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Не вдалося змінити доступ');
    api.setRoles.mockRejectedValue(new HttpErrorResponse({ status: 400 }));
    await press(role('support'));
    await press('button.save');
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Не вдалося зберегти ролі');
  });

  it('shows people of one role', async () => {
    const { el, settle } = await setup();
    const group = el.querySelector('select')!;
    group.value = 'annotator';
    group.dispatchEvent(new Event('change'));
    await settle();
    expect(api.users).toHaveBeenLastCalledWith(expect.objectContaining({ role: 'annotator' }));
  });

  it('is read-only for support', async () => {
    const { el, press } = await setup({ admin: false });
    expect(el.querySelector('button.requests')).toBeNull();
    await press('[data-user=u1]');
    expect(el.querySelector('button.save')).toBeNull();
    expect(el.querySelector('button.block')).toBeNull();
    expect(el.querySelector<HTMLInputElement>(role('admin'))!.disabled).toBe(true);
  });

  it('pages through people', async () => {
    const { press } = await setup({ page: { ...USERS, total: 45 } });
    await press('.mat-mdc-paginator-navigation-next');
    expect(api.users).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));
  });
});
