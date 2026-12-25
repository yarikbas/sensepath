import { PACKAGE, PUBLISHED } from '../../../testing/devices';
import { Behind, behind } from './behind';

describe('what the newest package does not have', () => {
  const keys = {
    id: 'k',
    name: 'Мої ключі',
    classKey: 'uah-100',
    photos: 3,
    readyAt: '2026-12-10T09:00:00Z',
  };
  const now = { models: [PUBLISHED], packages: [PACKAGE], configVersion: 1 };
  const nothing: Behind = { items: [], settings: false, model: null, removed: false };

  it('says nothing when everything is in it, or when there is no package yet', () => {
    expect(behind(now, [keys])).toBeNull();
    expect(behind({ ...now, packages: [], configVersion: 5 }, [keys])).toBeNull();
  });

  it('names own items that became ready after it', () => {
    const cup = { ...keys, id: 'c', name: 'Моя чашка' };
    expect(behind(now, [keys, cup])).toEqual({ ...nothing, items: [cup] });
  });

  it('names an own item that was changed after it, for example got more photos', () => {
    // Before the package was requested, but the devices service heard of it later.
    const changed = { ...keys, photos: 6, readyAt: '2026-12-10T09:59:59Z' };
    expect(behind(now, [changed])).toEqual({ ...nothing, items: [changed] });
  });

  it('leaves out the items that a new package would not have either', () => {
    expect(behind(now, [{ ...keys, id: 'c', classKey: 'cup' }])).toBeNull();
  });

  it('notices changed settings', () => {
    expect(behind({ ...now, configVersion: 2 }, [keys])).toEqual({ ...nothing, settings: true });
  });

  it('compares with the package that is on its way, not with one that failed', () => {
    const later = { ...PACKAGE, id: 'p2', configVersion: 2, requestedAt: '2026-12-11T10:00:00Z' };
    const building = { ...later, status: 'Requested' as const };
    const failed = { ...later, status: 'Failed' as const };
    expect(behind({ ...now, configVersion: 2, packages: [building, PACKAGE] }, [])).toBeNull();
    expect(behind({ ...now, configVersion: 2, packages: [failed, PACKAGE] }, [])).toEqual({
      ...nothing,
      settings: true,
    });
  });

  it('knows that a removed package has to be built again', () => {
    const removed = { ...PACKAGE, status: 'Removed' as const };
    expect(behind({ ...now, packages: [removed] }, [keys])).toEqual({ ...nothing, removed: true });
  });

  it('offers a newer ready-made model only to those who have the older one', () => {
    const old = { ...PUBLISHED, starter: true };
    const newer = { ...old, id: 'm2', version: 4, publishedAt: '2026-12-20T08:00:00Z' };
    expect(behind({ ...now, models: [newer, old] }, [])).toEqual({ ...nothing, model: newer });
    expect(behind({ ...now, models: [newer, PUBLISHED] }, [])).toBeNull();
    const onNewer = [{ ...PACKAGE, modelId: 'm2' }];
    expect(behind({ ...now, models: [newer, old], packages: onNewer }, [])).toBeNull();
  });
});
