import { TestBed } from '@angular/core/testing';
import { OwnRoles } from './own-roles';
import { AuthService } from '../../core/auth/auth.service';
import { Role } from '../../core/auth/auth.models';
import { fakeAuth } from '../../../testing/auth';
import { translocoTesting } from '../../../testing/i18n';

describe('OwnRoles', () => {
  async function setup(...roles: Role[]) {
    const chooseRoles = vi.fn().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      imports: [OwnRoles, translocoTesting()],
      providers: [{ provide: AuthService, useValue: { ...fakeAuth(...roles), chooseRoles } }],
    });
    const fixture = TestBed.createComponent(OwnRoles);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const box = (role: Role) => el.querySelector<HTMLInputElement>(`input[value=${role}]`)!;
    const save = async () => {
      el.querySelector<HTMLButtonElement>('button.save-roles')!.click();
      await fixture.whenStable();
      await fixture.whenStable();
    };
    return { el, box, save, chooseRoles };
  }

  it('starts from what the person does now and saves the change', async () => {
    const { el, box, save, chooseRoles } = await setup('user');
    expect([box('user').checked, box('helper').checked]).toEqual([true, false]);
    box('helper').click();
    await save();
    expect(chooseRoles).toHaveBeenCalledWith(['user', 'helper']);
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Збережено');
  });

  it('asks to choose something', async () => {
    const { el, box, save, chooseRoles } = await setup('user');
    box('user').click();
    await save();
    expect(chooseRoles).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Виберіть хоча б одне');
  });

  it('lets staff do only their staff work, and offers no staff roles', async () => {
    const { el, box, save, chooseRoles } = await setup('admin', 'user');
    expect(el.querySelectorAll('input').length).toBe(2);
    box('user').click();
    await save();
    expect(chooseRoles).toHaveBeenCalledWith([]);
  });

  it('says when saving failed', async () => {
    const { el, save, chooseRoles } = await setup('user');
    chooseRoles.mockRejectedValue(new Error('no'));
    await save();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Не вдалося зберегти');
  });
});
