import { jpegHeld } from '../../../testing/jpeg';
import { uprightBoxes } from './photo-orientation';

const box = { classKey: 'cup', x: 0.1, y: 0.2, width: 0.2, height: 0.3 };
const AS_STORED = { width: 80, height: 40 };
const UPRIGHT = { width: 40, height: 80 };

describe('uprightBoxes', () => {
  // Compared with what Pillow does with the same photos.
  it.each([
    [5, 0.2, 0.1],
    [6, 0.5, 0.1],
    [7, 0.5, 0.7],
    [8, 0.2, 0.7],
  ])('turns boxes drawn on the stored photo, EXIF %i', async (orientation, x, y) => {
    for (const little of [false, true]) {
      const photo = jpegHeld(orientation, 80, 40, little);
      const [turned] = await uprightBoxes([box], photo, AS_STORED);
      expect(turned.x).toBeCloseTo(x);
      expect(turned.y).toBeCloseTo(y);
      expect(turned).toMatchObject({ classKey: 'cup', width: 0.3, height: 0.2 });
    }
  });

  it('leaves boxes that already fit the upright photo', async () => {
    expect(await uprightBoxes([box], jpegHeld(6, 80, 40), UPRIGHT)).toEqual([box]);
    expect(await uprightBoxes([box], jpegHeld(1, 80, 40), AS_STORED)).toEqual([box]);
    expect(await uprightBoxes([box], jpegHeld(3, 80, 40), AS_STORED)).toEqual([box]);
  });

  it('leaves boxes of what is not a whole JPEG', async () => {
    for (const bytes of [
      [],
      [0x89, 0x50, 0x4e, 0x47],
      [0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2, 3, 4, 5, 6],
    ]) {
      expect(await uprightBoxes([box], new Blob([new Uint8Array(bytes)]), AS_STORED)).toEqual([
        box,
      ]);
    }
  });
});
