import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { fakeAuth } from '../../../testing/auth';
import { CONFIGURATION } from '../../../testing/devices';
import { AuthService } from '../auth/auth.service';
import { DevicesApi } from '../devices/devices-api';
import { Thing } from '../things/things';
import { ConfigurationDraft } from './draft';

const cup: Thing = { id: null, key: 'cup', name: 'Чашка', state: 'catalogue' };
const phone: Thing = { id: null, key: 'phone', name: 'Телефон', state: 'catalogue' };
const mine: Thing = { id: 'i9', key: 'keys', name: 'Мої ключі', state: 'ready' };

describe('ConfigurationDraft', () => {
  const api = {
    createConfiguration: vi.fn(),
    changeConfiguration: vi.fn(),
    configurations: vi.fn(),
  };
  let auth: ReturnType<typeof fakeAuth>;

  function setup() {
    TestBed.resetTestingModule();
    auth = fakeAuth('user');
    TestBed.configureTestingModule({
      providers: [
        { provide: DevicesApi, useValue: api },
        { provide: AuthService, useValue: auth },
      ],
    });
    return TestBed.inject(ConfigurationDraft);
  }

  beforeEach(() => {
    sessionStorage.clear();
    api.createConfiguration.mockReset().mockResolvedValue(CONFIGURATION);
    api.changeConfiguration.mockReset().mockResolvedValue({ ...CONFIGURATION, revision: 3 });
  });

  it('keeps what was changed while it was being saved', async () => {
    const draft = setup();
    draft.begin('Дім', 'm1', ['keys']);
    let answer!: (saved: unknown) => void;
    api.createConfiguration.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const saving = draft.save();

    draft.add(phone);
    answer({ ...CONFIGURATION, name: 'Дім', things: ['keys'], items: [] });
    await saving;

    expect(draft.now()).toMatchObject({ id: 'c1', things: ['keys', 'phone'] });
    expect(draft.changed()).toBe(true);
  });

  it('saves what was changed during a save on top of that save', async () => {
    const draft = setup();
    draft.open(CONFIGURATION);
    draft.add(phone);
    const updatedAt = '2026-12-26T10:00:00Z';
    let answer!: (saved: unknown) => void;
    api.changeConfiguration.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const saving = draft.save();
    draft.rename('Дача');
    answer({ ...CONFIGURATION, updatedAt });
    await saving;

    await draft.save();

    expect(api.changeConfiguration.mock.lastCall![1]).toMatchObject({
      name: 'Дача',
      changedFrom: updatedAt,
    });
  });

  it('starts a new one and saves it once it is complete', async () => {
    const draft = setup();
    expect([draft.now(), draft.changed()]).toEqual([null, false]);
    draft.begin('Дім', 'm1', ['keys']);
    draft.add(cup);
    draft.add(mine);
    draft.add(mine);
    expect(draft.changed()).toBe(true);
    await draft.save();
    expect(api.createConfiguration).toHaveBeenCalledWith({
      name: 'Дім',
      modelId: 'm1',
      things: ['keys', 'cup'],
      items: [{ itemId: 'i9', classKey: 'keys' }],
    });
    expect([draft.now()?.id, draft.changed()]).toEqual(['c1', false]);
  });

  it('knows whether anything has been changed', async () => {
    const draft = setup();
    draft.open(CONFIGURATION);
    expect(draft.changed()).toBe(false);
    draft.add(phone);
    expect([draft.has(phone), draft.changed()]).toEqual([true, true]);
    draft.remove(phone);
    expect(draft.changed()).toBe(false);
    draft.remove(cup);
    draft.add(cup);
    expect(draft.changed()).toBe(false);
    draft.rename('Дача');
    expect(draft.changed()).toBe(true);
    await draft.save();
    expect(api.changeConfiguration).toHaveBeenCalledWith(
      'c1',
      expect.objectContaining({ name: 'Дача' }),
    );
  });

  it('keeps the changes when the page is loaded again, but not for another person', () => {
    let draft = setup();
    draft.open(CONFIGURATION);
    draft.add(phone);
    draft = setup();
    draft.open(CONFIGURATION);
    expect(draft.has(phone)).toBe(true);

    auth.user.set({ id: 'u2', displayName: 'Інша' });
    expect([draft.now(), draft.changed()]).toEqual([null, false]);
    draft.drop();
    expect(sessionStorage.length).toBe(0);
  });

  const stale = () =>
    new HttpErrorResponse({ status: 409, error: { code: 'ConfigurationChanged' } });

  it('puts its changes into what another window has saved meanwhile', async () => {
    const draft = setup();
    draft.open({ ...CONFIGURATION, things: ['keys', 'cup'], items: [] });
    draft.add(phone);
    draft.remove(cup);
    draft.add(mine);
    const theirs = {
      ...CONFIGURATION,
      name: 'Дача',
      things: ['cup', 'umbrella'],
      items: [{ itemId: 'i5', classKey: 'bag' }],
      updatedAt: '2026-12-26T10:00:00Z',
    };
    api.changeConfiguration.mockRejectedValueOnce(stale());
    api.configurations.mockResolvedValue([theirs]);

    await draft.save();

    expect(api.changeConfiguration.mock.calls[0][1].changedFrom).toBe(CONFIGURATION.updatedAt);
    expect(api.changeConfiguration).toHaveBeenLastCalledWith('c1', {
      name: 'Дача',
      modelId: 'm1',
      things: ['umbrella', 'phone'],
      items: [
        { itemId: 'i5', classKey: 'bag' },
        { itemId: 'i9', classKey: 'keys' },
      ],
      changedFrom: theirs.updatedAt,
    });
  });

  it('tries only once more, and says when the configuration is gone', async () => {
    const draft = setup();
    draft.open(CONFIGURATION);
    draft.add(phone);
    api.changeConfiguration.mockRejectedValue(stale());
    api.configurations.mockResolvedValue([CONFIGURATION]);
    await expect(draft.save()).rejects.toMatchObject({ status: 409 });
    expect(api.changeConfiguration).toHaveBeenCalledTimes(2);

    api.configurations.mockResolvedValue([]);
    await expect(draft.save()).rejects.toMatchObject({ status: 409 });
    expect(draft.has(phone)).toBe(true);
  });

  it('takes the newer version when it opens, together with the changes', () => {
    const draft = setup();
    draft.open(CONFIGURATION);
    draft.add(phone);
    draft.open({ ...CONFIGURATION, things: ['cup'], updatedAt: '2026-12-26T10:00:00Z' });
    expect(draft.now()).toMatchObject({
      things: ['cup', 'phone'],
      changedFrom: '2026-12-26T10:00:00Z',
    });
  });

  it('is found by its address', () => {
    const draft = setup();
    draft.begin('Дім', 'm1', []);
    expect([draft.at('draft')?.name, draft.at('c1'), draft.at(undefined)]).toEqual([
      'Дім',
      null,
      null,
    ]);
  });

  it('keeps the changes when they could not be saved', async () => {
    const draft = setup();
    draft.begin('Дім', 'm1', ['keys']);
    api.createConfiguration.mockRejectedValue(new Error('offline'));
    await expect(draft.save()).rejects.toThrow('offline');
    expect(draft.changed()).toBe(true);
  });
});
