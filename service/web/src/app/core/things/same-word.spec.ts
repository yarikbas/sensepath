import { sameWord } from './same-word';

describe('sameWord', () => {
  it.each([
    ['парасолю', 'парасоля'],
    ['чашок', 'чашка'],
    ['ключ', 'ключі'],
    ['окулярів', 'окуляри'],
    ['гаманця', 'гаманець'],
    ['keys', 'key'],
  ])('takes "%s" and "%s" for one word', (a, b) => {
    expect(sameWord(a, b)).toBe(true);
    expect(sameWord(b, a)).toBe(true);
  });

  it.each([
    ['стіл', 'стілець'],
    ['телефон', 'телевізор'],
    ['миша', 'мишка'],
    ['банка', 'банкомат'],
    ['ніж', 'ніс'],
    ['миска', 'мишка'],
  ])('tells "%s" from "%s"', (a, b) => {
    expect(sameWord(a, b)).toBe(false);
  });
});
