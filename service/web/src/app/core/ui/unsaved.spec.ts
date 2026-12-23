import { TestBed } from '@angular/core/testing';
import { Confirm } from './confirm';
import { unsavedGuard } from './unsaved';

describe('unsavedGuard', () => {
  const confirm = { ask: vi.fn() };
  const leave = (unsaved: boolean) =>
    TestBed.runInInjectionContext(() =>
      unsavedGuard({ hasUnsaved: () => unsaved }, null!, null!, null!),
    );

  beforeEach(() => {
    confirm.ask.mockReset();
    TestBed.configureTestingModule({ providers: [{ provide: Confirm, useValue: confirm }] });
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
});
