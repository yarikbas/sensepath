import { PUBLISHED } from '../../../testing/devices';
import { kindFit, leftOut } from './own-items';

describe('own items and the model of the device', () => {
  const other = { ...PUBLISHED, id: 'm2', labels: ['keys'] };
  const chosen = { models: [PUBLISHED, other], model: PUBLISHED, active: ['uah-100'] };

  it.each([
    ['uah-100', 'known'],
    ['uah-500', 'muted'],
    ['keys', 'elsewhere'],
    ['thermos', 'nowhere'],
  ])('says about %s: %s', (key, fit) => {
    expect(kindFit(key, chosen)).toBe(fit);
  });

  it('claims nothing without a model', () => {
    const none = { models: [], model: null, active: [] };
    expect(kindFit('keys', none)).toBeNull();
    expect(
      leftOut(
        [{ id: 'i', name: 'Ключі', classKey: 'keys', photos: 3, readyAt: '2026-12-10T09:00:00Z' }],
        none,
      ),
    ).toEqual([]);
  });

  it('finds the items that the package will not have', () => {
    const keys = {
      id: 'i1',
      name: 'Мої ключі',
      classKey: 'keys',
      photos: 3,
      readyAt: '2026-12-10T09:00:00Z',
    };
    const note = {
      id: 'i2',
      name: 'Моя сотня',
      classKey: 'uah-500',
      photos: 3,
      readyAt: '2026-12-10T09:00:00Z',
    };
    // A muted kind still gets into the package: the person may turn it on.
    expect(leftOut([keys, note], chosen)).toEqual([keys]);
  });
});
