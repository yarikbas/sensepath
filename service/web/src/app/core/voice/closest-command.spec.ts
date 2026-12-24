import { closestCommand } from './closest-command';

describe('closestCommand', () => {
  const phrases = {
    devices: ['мої пристрої', 'пристрої'],
    model: ['моя модель'],
    login: ['вхід'],
  };

  it('is sure when nearly every letter fits', () => {
    expect(closestCommand('мої пристроі', phrases)).toEqual({
      id: 'devices',
      phrase: 'мої пристрої',
      sure: true,
    });
    // A recogniser may split a word in two.
    expect(closestCommand('моя мо дель', phrases)?.sure).toBe(true);
  });

  it('is not sure when more than a quarter of the letters differs', () => {
    expect(closestCommand('мою мадерь', phrases)).toEqual({
      id: 'model',
      phrase: 'моя модель',
      sure: false,
    });
  });

  it('is not sure when two commands are almost equally close', () => {
    const alike = { on: ['читай сайт'], off: ['читав сайт'] };
    expect(closestCommand('читак сайт', alike)?.sure).toBe(false);
  });

  it('finds nothing in a far phrase, in silence or next to a short command', () => {
    expect(closestCommand('яка сьогодні погода', phrases)).toBeNull();
    expect(closestCommand('', phrases)).toBeNull();
    expect(closestCommand('вихід', phrases)).toBeNull();
  });
});
