import { findNames } from './find-name';

describe('findNames', () => {
  const names = ['Зберегти', 'Зберегти чернетку', 'Чашка', 'Видалити фото 1', 'Видалити фото 2'];

  it('prefers the exact name, then its beginning, then its words', () => {
    expect(findNames('зберегти', names)).toEqual([0]);
    expect(findNames('чернетку', names)).toEqual([1]);
    expect(findNames('видалити', names)).toEqual([3, 4]);
    expect(findNames('видалити фото 2', names)).toEqual([4]);
  });

  it('understands other endings of a word', () => {
    expect(findNames('чашку', names)).toEqual([2]);
  });

  it('finds nothing for unknown words and for silence', () => {
    expect(findNames('погода', names)).toEqual([]);
    expect(findNames(' ', names)).toEqual([]);
  });

  it('does not mind where one word ends and the other begins, nor the case of both', () => {
    const models = ['Речі вдома', 'Речі надворі'];
    expect(findNames('речі в дома', models)).toEqual([0]);
    expect(findNames('речей вдома', models)).toEqual([0]);
  });
});
