import { addText, spokenEmail, spokenNumber } from './spoken-text';

const EMAIL = {
  'джимейл ком': 'gmail.com',
  джимейл: 'gmail',
  'gmail com': 'gmail.com',
  'укр нет': 'ukr.net',
  равлик: '@',
  крапка: '.',
  'нижнє підкреслення': '_',
  ком: 'com',
};
const LETTERS = { о: 'o', л: 'l', е: 'e', н: 'n', а: 'a', б: 'b', с: 's', р: 'r', я: 'ia' };
const MARKS = { кома: ',', крапка: '.', 'знак питання': '?', 'новий рядок': '\n' };

describe('spokenEmail', () => {
  const email = (text: string) => spokenEmail(text, EMAIL, LETTERS);

  it('writes an address said in words with Latin letters', () => {
    expect(email('Олена крапка Басараб равлик джимейл крапка ком')).toBe('olena.basarab@gmail.com');
    expect(email('олена 85 равлик укр нет')).toBe('olena85@ukr.net');
    expect(email('олена равлик джимейл ком.')).toBe('olena@gmail.com');
  });

  it('keeps an address the browser has already recognised', () => {
    expect(email('Olena@gmail.com')).toBe('olena@gmail.com');
    expect(email('olena нижнє підкреслення b @ gmail com')).toBe('olena_b@gmail.com');
  });
});

describe('spokenNumber', () => {
  const words = { три: 3, п: 5, двадцять: 20, сто: 100 };

  it('understands digits and words', () => {
    expect(spokenNumber('12 місяців', words)).toBe(12);
    expect(spokenNumber('1,5', words)).toBe(1.5);
    expect(spokenNumber('сто двадцять три', words)).toBe(123);
    expect(spokenNumber('не знаю', words)).toBeNull();
  });
});

describe('addText', () => {
  it('starts with a capital letter and goes on after what is there', () => {
    expect(addText('', 'мої ключі', MARKS, false)).toBe('Мої ключі');
    expect(addText('Мої ключі', 'від дому', MARKS, false)).toBe('Мої ключі від дому');
  });

  it('drops the full stop some browsers add to a short name', () => {
    expect(addText('', 'Мої ключі.', MARKS, false)).toBe('Мої ключі');
    expect(addText('', 'Пристрій мовчить.', MARKS, true)).toBe('Пристрій мовчить.');
  });

  it('understands punctuation said in words', () => {
    expect(
      addText('', 'добрий день кома пристрій мовчить крапка що робити знак питання', MARKS, true),
    ).toBe('Добрий день, пристрій мовчить. Що робити?');
    expect(addText('Привіт', 'новий рядок дякую', MARKS, true)).toBe('Привіт\nДякую');
    expect(addText('Привіт', 'новий рядок дякую', MARKS, false)).toBe('Привіт дякую');
    expect(addText('', 'коматозний стан', MARKS, true)).toBe('Коматозний стан');
  });
});
