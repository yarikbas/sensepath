import { ItemCounts, f1Of, plainQuality } from './model-quality';

const item = (label: string, objects: number, found: number, named: number): ItemCounts => ({
  label,
  objects,
  found,
  named,
});

describe('plainQuality', () => {
  it('counts out of ten and names the best and the weakest things', () => {
    const quality = plainQuality([
      item('door', 11, 3, 5),
      item('cup', 30, 27, 30),
      item('glasses', 20, 20, 20),
      item('wallet', 2, 0, 0), // two wallets prove nothing
    ]);

    expect(quality).toEqual({
      finds: 8,
      right: 9,
      objects: 63,
      rough: false,
      best: ['glasses', 'cup'],
      weak: ['door'],
    });
  });

  it('does not promise perfection to a model with a mistake', () => {
    expect(plainQuality([item('cup', 100, 99, 100)])).toMatchObject({ finds: 9, right: 9 });
    expect(plainQuality([item('cup', 100, 100, 100)])).toMatchObject({ finds: 10, right: 10 });
    expect(plainQuality([item('cup', 100, 1, 100)])).toMatchObject({ finds: 1, right: 1 });
  });

  it('says when there is too little proof or nothing was named', () => {
    expect(plainQuality([item('cup', 6, 0, 0)])).toMatchObject({
      finds: 0,
      right: null,
      rough: true,
      weak: ['cup'],
    });
    expect(plainQuality([])).toMatchObject({ finds: 0, right: null, objects: 0, best: [] });
  });

  it('F1 is the balance of finding and being right', () => {
    expect(f1Of({ objects: 4, found: 3, named: 4 })).toBe(0.75);
    expect(f1Of({ objects: 10, found: 5, named: 5 })).toBeCloseTo(2 / 3);
    expect(f1Of({ objects: 0, found: 0, named: 0 })).toBe(0);
  });
});
