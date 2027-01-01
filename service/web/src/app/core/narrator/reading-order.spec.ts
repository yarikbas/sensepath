import { piecesOf, textOf } from './reading-order';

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

describe('piecesOf', () => {
  const pieces = (html: string) => {
    const root = document.createElement('div');
    root.innerHTML = html;
    document.body.append(root);
    const found = piecesOf(root, (key) => key).map((p) => textOf(p.element));
    root.remove();
    return found;
  };

  it('makes a pause between two things in one row', () => {
    const row = '<p><b style="display: block">v </b> <time style="display: block">7:46</time></p>';
    expect(pieces(`${row}<p>Не <b>працює</b></p>`)).toEqual(['v. 7:46', 'Не працює']);
  });

  it('does not take a whole window for the text of one of its lines', () => {
    expect(
      pieces('<div><h2>Зберегти?</h2><app-text>Є зміни.</app-text><button>Так</button></div>'),
    ).toEqual(['Зберегти?', 'Є зміни.', 'Так']);
  });

  it('leaves out what is inside a closed list', () => {
    const list = '<summary>Усі питання</summary><p>Перше</p>';
    expect(pieces(`<details>${list}</details>`)).toEqual(['Усі питання']);
    expect(pieces(`<details open>${list}</details>`)).toEqual(['Усі питання', 'Перше']);
  });
});
