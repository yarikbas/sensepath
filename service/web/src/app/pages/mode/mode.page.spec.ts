import { TestBed } from '@angular/core/testing';
import { ModePage } from './mode.page';
import { AuthService } from '../../core/auth/auth.service';
import { Role } from '../../core/auth/auth.models';
import { fakeAuth } from '../../../testing/auth';
import { translocoTesting } from '../../../testing/i18n';

describe('ModePage', () => {
  async function setup(mode: Role, ...others: Role[]) {
    const auth = fakeAuth(mode, ...others);
    const checkRoles = vi.fn(async () => undefined);
    const requestAnnotator = vi.fn(async (wanted: boolean) =>
      auth.user.update((u) => ({ ...u!, annotatorRequest: wanted ? 'Waiting' : null })),
    );
    const switchMode = vi.fn(async (m: Role) => auth.mode.set(m));
    TestBed.configureTestingModule({
      imports: [ModePage, translocoTesting()],
      providers: [
        { provide: AuthService, useValue: { ...auth, switchMode, checkRoles, requestAnnotator } },
      ],
    });
    const fixture = TestBed.createComponent(ModePage);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    await fixture.whenStable();
    const offered = () =>
      [...el.querySelectorAll<HTMLButtonElement>('button[data-mode]')].map(
        (b) => b.dataset['mode'],
      );
    const press = async (m: Role) => {
      el.querySelector<HTMLButtonElement>(`button[data-mode=${m}]`)!.click();
      await fixture.whenStable();
      await fixture.whenStable();
    };
    return { el, fixture, offered, press, switchMode, checkRoles, requestAnnotator };
  }

  it('offers a device user to help, and no staff modes', async () => {
    const { el, offered } = await setup('user');
    expect(offered()).toEqual(['helper']);
    expect(el.textContent).not.toContain('Адміністратор');
    expect(el.querySelector('button')?.getAttribute('aria-label')).toContain('Помічник');
  });

  it('switches, says so and keeps the keyboard focus', async () => {
    const { el, offered, press, switchMode } = await setup('user');
    await press('helper');
    expect(switchMode).toHaveBeenCalledWith('helper');
    expect(offered()).toEqual(['user']);
    const status = el.querySelector('[role="status"]')!;
    expect(status.textContent).toContain('Помічник');
    expect(document.activeElement).toBe(status);
  });

  it('offers staff the modes of their roles too', async () => {
    const { offered } = await setup('admin', 'support');
    expect(offered()).toEqual(['user', 'helper', 'support']);
  });

  it('says when it did not work', async () => {
    const { el, press, switchMode } = await setup('user');
    switchMode.mockRejectedValue(new Error('no'));
    await press('helper');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Не вдалося');
  });

  it('lets a person ask for the annotator role and take the request back', async () => {
    const { el, fixture, checkRoles, requestAnnotator } = await setup('helper');
    // The admin may have answered in the meantime.
    expect(checkRoles).toHaveBeenCalled();
    el.querySelector<HTMLButtonElement>('button.send-request')!.click();
    await fixture.whenStable();
    expect(requestAnnotator).toHaveBeenLastCalledWith(true);
    expect(el.querySelector('.ask')!.textContent).toContain('Прохання надіслано');
    expect(document.activeElement).toBe(el.querySelector('.ask-title'));

    el.querySelector<HTMLButtonElement>('button.take-back')!.click();
    await fixture.whenStable();
    expect(requestAnnotator).toHaveBeenLastCalledWith(false);
    expect(el.querySelector('button.send-request')).not.toBeNull();
  });

  it('has nothing to ask when the person is an annotator', async () => {
    const { el, offered } = await setup('helper', 'annotator');
    expect(el.querySelector('.ask')).toBeNull();
    expect(offered()).toContain('annotator');
  });
});
