import { MIN_SIDE, isBigEnough, moved, rectBetween, stretched } from './box-math';

describe('box math', () => {
  const box = { x: 0.2, y: 0.3, width: 0.4, height: 0.2 };
  const near = (r: object, e: object) => {
    for (const [k, v] of Object.entries(e)) {
      expect((r as Record<string, number>)[k], k).toBeCloseTo(v);
    }
  };

  it('makes the same box in whatever direction it was drawn, cut at the edge of the photo', () => {
    near(rectBetween({ x: 0.6, y: 0.5 }, { x: 0.2, y: 0.3 }), box);
    near(rectBetween({ x: 0.5, y: 0.5 }, { x: 1.4, y: -0.2 }), {
      x: 0.5,
      y: 0,
      width: 0.5,
      height: 0.5,
    });
  });

  it('takes a slip of the finger for no box', () => {
    expect(isBigEnough(rectBetween({ x: 0.5, y: 0.5 }, { x: 0.505, y: 0.9 }))).toBe(false);
    expect(isBigEnough(box)).toBe(true);
  });

  it('moves a box without changing its size and stops at the edge', () => {
    near(moved(box, 0.1, -0.1), { ...box, x: 0.3, y: 0.2 });
    near(moved(box, 5, 5), { ...box, x: 0.6, y: 0.8 });
  });

  it('stretches from one corner, the opposite one stays', () => {
    near(stretched(box, 'se', { x: 0.9, y: 0.9 }), { ...box, width: 0.7, height: 0.6 });
    near(stretched(box, 'nw', { x: 0.1, y: 0.1 }), { x: 0.1, y: 0.1, width: 0.5, height: 0.4 });
    // Past the opposite corner: as small as a box can be, not inside out.
    near(stretched(box, 'ne', { x: 0, y: 0.9 }), { x: 0.2, width: MIN_SIDE, height: MIN_SIDE });
  });

  it('keeps a tiny box in the corner on the photo', () => {
    const tiny = { x: 0, y: 0, width: 0.004, height: 0.004 };
    near(stretched(tiny, 'nw', { x: -1, y: -1 }), tiny);
  });
});
