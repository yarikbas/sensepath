import { ClosestMeaning, NONE } from './closest-meaning';

describe('ClosestMeaning', () => {
  const v = (...values: number[]) => new Float32Array(values);
  const meaning = new ClosestMeaning([
    { id: 'billing', vector: v(1, 0, 0) },
    { id: 'billing', vector: v(0.9, 0.1, 0) },
    { id: 'support', vector: v(0, 1, 0) },
    { id: 'support', vector: v(0.1, 0.9, 0) },
    { id: NONE, vector: v(0, 0, 1) },
    { id: NONE, vector: v(0, 0.1, 0.9) },
  ]);
  const any = () => true;

  it('finds the command with the closest examples', () => {
    expect(meaning.find(v(0.95, 0.05, 0), any)).toEqual(['billing']);
  });

  it('leaves the choice between two equally close commands to the person', () => {
    expect(meaning.find(v(0.51, 0.49, 0), any)).toEqual(['billing', 'support']);
  });

  it('does not take ordinary talk for a command', () => {
    expect(meaning.find(v(0, 0.05, 1), any)).toEqual([]);
  });

  it('finds nothing when nothing is close enough', () => {
    expect(meaning.find(v(0.33, 0.35, 0.33), any)).toEqual([]);
  });

  it('leaves out what cannot be done now', () => {
    expect(meaning.find(v(1, 0, 0), (id) => id !== 'billing')).toEqual([]);
  });
});
