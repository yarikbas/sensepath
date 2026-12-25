import { Pieces } from './pieces';

describe('Pieces', () => {
  const pieces = new Pieces([
    ['<s>', 0],
    ['<pad>', 0],
    ['</s>', 0],
    ['<unk>', 0],
    ['▁мо', -3],
    ['ї', -4],
    ['▁мої', -5],
    ['▁', -2],
    ['ключі', -6],
    ['▁клю', -5],
    ['чі', -5],
  ]);

  it('takes the most likely pieces, not the first or the longest ones', () => {
    expect(pieces.idsOf('мої ключі')).toEqual([0, 6, 7, 8, 2]);
  });

  it('marks letters it does not know', () => {
    expect(pieces.idsOf('мої x')).toEqual([0, 6, 7, 3, 2]);
  });
});
