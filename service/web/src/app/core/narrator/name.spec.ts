import { spokenName } from './name';

describe('spokenName', () => {
  const named = (html: string) => {
    const box = document.createElement('div');
    box.innerHTML = html;
    document.body.append(box);
    const name = spokenName(box.firstElementChild!);
    box.remove();
    return name.replace(/\s+/g, ' ').trim();
  };

  it('makes a pause between the lines of a card that is one link', () => {
    expect(
      named(
        '<a href="/x"><svg aria-hidden="true"></svg><h2>Відповідати</h2><p>Чекають: 3.</p><p>Термінових: <b>1</b></p></a>',
      ),
    ).toBe('Відповідати. Чекають: 3. Термінових: 1');
  });

  it('leaves a name of one line and a name given on purpose as they are', () => {
    expect(named('<button>Зберегти <b>усе</b></button>')).toBe('Зберегти усе');
    expect(named('<button><span>Далі</span><p hidden>ні</p></button>')).toBe('Далі');
    expect(named('<button aria-label="Закрити"><p>а</p><p>б</p></button>')).toBe('Закрити');
  });
});
