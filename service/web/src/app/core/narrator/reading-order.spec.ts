import { textOf } from './reading-order';

describe('textOf', () => {
  const said = (html: string) => {
    const element = document.createElement('div');
    element.innerHTML = html;
    return textOf(element);
  };

  it('makes a pause between a title and the text below it', () => {
    expect(said('<h2>Фото розмите</h2><p>Тримайте телефон нерухомо.</p>')).toBe(
      'Фото розмите. Тримайте телефон нерухомо.',
    );
    expect(said('<h2>Зберегти зміни?</h2><p>Їх ще не збережено.</p>')).toBe(
      'Зберегти зміни? Їх ще не збережено.',
    );
  });

  it('leaves a title with nothing below as it is', () => {
    expect(said('<h2> Фото <b>розмите</b> </h2>\n')).toBe('Фото розмите');
  });
});
