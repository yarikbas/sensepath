import { TestBed } from '@angular/core/testing';
import { fakeAuth } from '../../../testing/auth';
import { AuthService } from '../auth/auth.service';
import { Confirm } from './confirm';
import { unsavedGuard } from './unsaved';

describe('unsavedGuard', () => {
  const confirm = { ask: vi.fn() };
  let auth: ReturnType<typeof fakeAuth>;
  const leave = (unsaved: boolean) =>
    TestBed.runInInjectionContext(() =>
      unsavedGuard({ hasUnsaved: () => unsaved }, null!, null!, null!),
    );

  beforeEach(() => {
    confirm.ask.mockReset();
    auth = fakeAuth('user');
    TestBed.configureTestingModule({
      providers: [
        { provide: Confirm, useValue: confirm },
        { provide: AuthService, useFactory: () => auth },
      ],
    });
  });

  it('lets go when everything is saved', async () => {
    expect(await leave(false)).toBe(true);
    expect(confirm.ask).not.toHaveBeenCalled();
  });

  it('asks before changes are lost', async () => {
    confirm.ask.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(await leave(true)).toBe(false);
    expect(await leave(true)).toBe(true);
  });

  it('does not keep a person who has signed out', async () => {
    auth = fakeAuth();
    expect(await leave(true)).toBe(true);
    expect(confirm.ask).not.toHaveBeenCalled();
  });
});
