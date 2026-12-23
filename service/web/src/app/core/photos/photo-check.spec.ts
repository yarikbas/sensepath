import { flawOf } from './photo-check';

/** A grey picture made pixel by pixel. */
function picture(value: (x: number, y: number) => number, width = 80, height = 60): Uint8Array {
  return Uint8Array.from({ length: width * height }, (_, i) =>
    value(i % width, Math.floor(i / width)),
  );
}

describe('flawOf', () => {
  const squares = (light: number, dark: number) => (x: number, y: number) =>
    (x >> 2) % 2 === (y >> 2) % 2 ? light : dark;

  it('finds nothing wrong with a light picture with clear edges', () => {
    expect(flawOf(picture(squares(200, 80)), 80, 60)).toBeNull();
  });

  it('finds a dark picture, even a sharp one', () => {
    expect(flawOf(picture(squares(50, 5)), 80, 60)).toBe('Dark');
  });

  it('finds a picture without a single clear edge', () => {
    const waves = picture((x, y) => 128 + 60 * Math.sin(x / 12) + 40 * Math.cos(y / 12));
    expect(flawOf(waves, 80, 60)).toBe('Blurry');
  });

  it('accepts a sharp thing in front of a soft background', () => {
    const thing = picture((x, y) => (x < 20 && y < 15 ? squares(200, 60)(x, y) : 150));
    expect(flawOf(thing, 80, 60)).toBeNull();
  });
});
