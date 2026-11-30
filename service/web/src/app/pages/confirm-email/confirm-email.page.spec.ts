import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { ConfirmEmailPage } from './confirm-email.page';
import { AuthService } from '../../core/auth/auth.service';
import { translocoTesting } from '../../../testing/i18n';

describe('ConfirmEmailPage', () => {
  const auth = { confirmEmail: vi.fn() };

  async function setup(params: Record<string, string>) {
    auth.confirmEmail.mockReset();
    TestBed.configureTestingModule({
      imports: [ConfirmEmailPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap(params) } },
        },
      ],
    });
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    return { router };
  }

  async function render() {
    const fixture = TestBed.createComponent(ConfirmEmailPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('confirms with the link parameters and goes home', async () => {
    const { router } = await setup({ userId: 'u1', token: 't1' });
    auth.confirmEmail.mockResolvedValue(undefined);
    await render();
    expect(auth.confirmEmail).toHaveBeenCalledWith('u1', 't1');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/');
  });

  it('explains an invalid link', async () => {
    await setup({ userId: 'u1', token: 'bad' });
    auth.confirmEmail.mockRejectedValue(new Error('400'));
    const el = await render();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('недійсне');
  });

  it('does not call the server without parameters', async () => {
    await setup({});
    const el = await render();
    expect(auth.confirmEmail).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
  });
});
