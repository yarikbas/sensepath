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
  const api = { createConfiguration: vi.fn(), changeConfiguration: vi.fn() };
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

  it('keeps the changes when they could not be saved', async () => {
    const draft = setup();
    draft.begin('Дім', 'm1', ['keys']);
    api.createConfiguration.mockRejectedValue(new Error('offline'));
    await expect(draft.save()).rejects.toThrow('offline');
    expect(draft.changed()).toBe(true);
  });
});
