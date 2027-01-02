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

  it('keeps a dot that was said at the end of a part, not the one the browser adds', () => {
    expect(email('олена равлик джимейл крапка')).toBe('olena@gmail.');
    expect(email('олена равлик джимейл крапка.')).toBe('olena@gmail.');
  });

  it('drops the marks a pause leaves next to «@» and takes a dot stuck to a word', () => {
    expect(email('Олена 27. Равлик. Олена.ком')).toBe('olena27@olena.com');
    expect(email('олена-равлик, олена крапкаком')).toBe('olena@olena.com');
  });

  it('keeps an address the browser has already recognised', () => {
    expect(email('Olena@gmail.com')).toBe('olena@gmail.com');
    expect(email('olena нижнє підкреслення b @ gmail com')).toBe('olena_b@gmail.com');
  });
});

describe('a mark both said and written', () => {
  it('is put once', () => {
    expect(addText('', 'Що робити в? знак питання', MARKS, true)).toBe('Що робити в?');
    expect(addText('', 'Чекаю...', MARKS, true)).toBe('Чекаю...');
  });
});

describe('spokenNumber', () => {
  const words = { один: 1, два: 2, три: 3, п: 5, двадцять: 20, сто: 100 };

  it('understands digits and words', () => {
    expect(spokenNumber('12 місяців', words)).toBe(12);
    expect(spokenNumber('1,5', words)).toBe(1.5);
    expect(spokenNumber('сто двадцять три', words)).toBe(123);
    expect(spokenNumber('не знаю', words)).toBeNull();
  });

  it('understands a fraction said in words', () => {
    expect(spokenNumber('один кома п', words)).toBe(1.5);
    expect(spokenNumber('2 кома 3', words)).toBe(2.3);
    expect(spokenNumber('двадцять три кома п', words)).toBe(23.5);
    expect(spokenNumber('поріг нуль кома нуль п', { ...words, нуль: 0 })).toBe(0.05);
    expect(spokenNumber('два кома двадцять п', words)).toBe(2.25);
    expect(spokenNumber('п’ять', { "п'ять": 5 })).toBe(5);
    expect(spokenNumber('сума 120 кома 50', words)).toBe(120.5);
  });

  it('reads digits said one by one as one number instead of adding them up', () => {
    expect(spokenNumber('один два', words)).toBe(12);
    expect(spokenNumber('1 2', words)).toBe(12);
    expect(spokenNumber('1 000', words)).toBe(1000);
    expect(spokenNumber('двадцять три', words)).toBe(23);
    expect(spokenNumber('двадцять сто', words)).toBeNull();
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
