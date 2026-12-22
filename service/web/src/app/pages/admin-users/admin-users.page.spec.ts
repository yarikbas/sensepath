import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { AdminUsersPage } from './admin-users.page';
import { AdminApi } from '../../core/admin/admin-api';
import { AuthService } from '../../core/auth/auth.service';
import { USERS } from '../../../testing/admin';
import { translocoTesting } from '../../../testing/i18n';

describe('AdminUsersPage', () => {
  const api = { users: vi.fn(), setRoles: vi.fn() };
  const auth = { hasAnyRole: vi.fn(), user: () => ({ id: 'u2' }) };

  async function setup(admin = true, page = USERS) {
    Object.values(api).forEach((f) => f.mockReset());
    auth.hasAnyRole.mockReturnValue(admin);
    api.users.mockResolvedValue(page);
    await TestBed.configureTestingModule({
      imports: [AdminUsersPage, translocoTesting()],
      providers: [
        { provide: AdminApi, useValue: api },
        { provide: AuthService, useValue: auth },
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

  it('lets an admin change roles and save them', async () => {
    const { fixture, el } = await setup();
    api.setRoles.mockResolvedValue(undefined);
    const row = el.querySelectorAll('tbody tr')[0];
    const box = row.querySelector<HTMLInputElement>('input[value=annotator]')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    row.querySelector<HTMLButtonElement>('button.save')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.setRoles).toHaveBeenCalledWith('u1', ['user', 'annotator']);
    expect(el.querySelector('[role=status]')?.textContent).toContain('Ролі збережено');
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
    expect(el.querySelector<HTMLInputElement>('input[value=admin]')!.disabled).toBe(true);
  });

  it('pages through users', async () => {
    const { fixture, el } = await setup(true, { ...USERS, total: 45 });
    el.querySelector<HTMLButtonElement>('button.next')!.click();
    await fixture.whenStable();
    expect(api.users).toHaveBeenLastCalledWith('', 2);
  });
});
