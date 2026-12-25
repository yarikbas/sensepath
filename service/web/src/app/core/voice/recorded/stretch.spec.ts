import { stretched } from './stretch';

const RATE = 24_000;
const tone = (hertz: number, seconds: number) =>
  Float32Array.from({ length: RATE * seconds }, (_, i) =>
    Math.sin((2 * Math.PI * hertz * i) / RATE),
  );
/** How many times a second the wave goes up through zero. */
const pitch = (sound: Float32Array) => {
  const middle = sound.slice(RATE / 10, -RATE / 10);
  const ups = middle.filter((v, i) => i > 0 && middle[i - 1] < 0 && v >= 0).length;
  return (ups * RATE) / middle.length;
};

describe('stretched', () => {
  it.each([1.25, 1.5, 2])('is shorter at the speed %d, but no higher and no quieter', (speed) => {
    const fast = stretched(tone(120, 2), RATE, speed);
    expect(fast.length / RATE).toBeCloseTo(2 / speed, 1);
    expect(Math.abs(pitch(fast) - 120)).toBeLessThan(4);
    const loudest = fast.slice(RATE / 10, -RATE / 10).reduce((a, b) => Math.max(a, b), 0);
    expect(loudest).toBeGreaterThan(0.9);
    expect(loudest).toBeLessThan(1.1);
  });

  it('leaves a recording alone at the usual speed, and one too short to be cut', () => {
    const sound = tone(120, 1);
    expect(stretched(sound, RATE, 1)).toEqual(sound);
    expect(stretched(sound.slice(0, 500), RATE, 2)).toHaveLength(500);
  });
});
