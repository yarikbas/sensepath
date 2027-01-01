import uk from '../../../../../public/i18n/uk.json';
import index from '../../../../../public/voice/uk/clips.json';
import { Clips, Step, liveStepsOf, stepsOf } from './clips';

/** Every recording is named after what is said in it. */
function clips(...said: string[]): Clips {
  return new Map([...said, '#а', '#н', '#g', '#.', '#,', '#@', '#-'].map((key) => [key, key]));
}

/** Pauses as "|" and "||", unknown words in angle brackets. */
function plan(
  text: string,
  known: Clips,
  steps: (text: string, clips: Clips) => Step[] = stepsOf,
): string[] {
  return written(steps(text, known));
}

function written(steps: readonly Step[]): string[] {
  return steps.map((step) =>
    'pause' in step
      ? step.pause > 200
        ? '||'
        : '|'
      : 'clip' in step
        ? step.clip
        : 'text' in step
          ? `<${step.text}>`
          : `{${written(step.steps).join(' ')}}`,
  );
}

describe('stepsOf', () => {
  it('takes the longest recordings and pauses at signs', () => {
    const known = clips('мої', 'мої пристрої', 'кнопка', 'натисніть enter');
    expect(plan('«Мої пристрої», кнопка. Натисніть  Enter!', known)).toEqual([
      'мої пристрої',
      '|',
      'кнопка',
      '||',
      'натисніть enter',
    ]);
  });

  it('keeps the modifier in an offline keyboard shortcut', () => {
    const known = clips('#a', '#l', '#t', '#+', '2');
    expect(plan('Alt+2', known)).toEqual(['#a', '#l', '#t', '#+', '2']);
  });

  it('does not depend on capital letters, apostrophes and the way letters are encoded', () => {
    expect(plan('Комп’ютер ЇЖА', clips("комп'ютер", 'їжа'))).toEqual(["комп'ютер", 'їжа']);
  });

  it('gives unknown words back as they were written, together', () => {
    const known = clips('видалити', 'фото', '1');
    expect(plan('Видалити «Ключі Олега, старі»: 1 фото', known)).toEqual([
      'видалити',
      '<Ключі Олега, старі>',
      '|',
      '1',
      'фото',
    ]);
  });

  it('puts numbers together', () => {
    const known = clips('2000', '300', '26', '7', '0', '5', '10', '#тисяч', '%');
    expect(plan('2326', known)).toEqual(['2000', '300', '26']);
    expect(plan('10\u00a0007', known)).toEqual(['10', '#тисяч', '7']);
    expect(plan('7,5%', known)).toEqual(['7', '#,', '5', '%']);
    expect(plan('0', known)).toEqual(['0']);
  });

  it('does not stop after a shortened word inside a sentence', () => {
    const known = clips('3 січня', '2027 р', 'о 14', '0', '5', 'готово', 'до');
    expect(plan('До 3 січня 2027\u00a0р. о 14:05. Готово', known)).toEqual([
      'до',
      '3 січня',
      '2027 р',
      'о 14',
      '0',
      '5',
      '||',
      'готово',
    ]);
    expect(plan('До 2027 р. Готово', known)).toEqual(['до', '2027 р', '||', 'готово']);
  });

  it('says a long number and one with a zero in front by digits', () => {
    const known = clips('0', '5', '7');
    expect(plan('0507', known)).toEqual(['0', '5', '0', '7']);
    expect(plan('5075075', known)).toEqual(['5', '0', '7', '5', '0', '7', '5']);
  });

  it('names the signs inside an address, but not inside a word', () => {
    const known = clips('будь', 'яка', 'my', 'gmail', 'com');
    expect(plan('my-my@gmail.com', known)).toEqual(['my', '#-', 'my', '#@', 'gmail', '#.', 'com']);
    expect(plan('будь-яка', known)).toEqual(['будь', 'яка']);
  });

  it('names a letter that is said alone, as when somebody types', () => {
    const known = clips('а', 'н', 'на');
    expect(plan('Н', known)).toEqual(['#н']);
    expect(plan('на а', known)).toEqual(['на', 'а']);
  });

  it('names the letters of a word that is read letter by letter', () => {
    const known = clips('а', 'на', 'крапка', '5');
    expect(plan('Н, а, крапка, 5, G', known)).toEqual(
      ['#н', '#а', 'крапка', '5', '#g'].flatMap((clip, i) => (i > 0 ? ['|', clip] : [clip])),
    );
    expect(plan('на, а кнопка', known)).toEqual(['на', '|', 'а', '<кнопка>']);
  });

  it('keeps words of two alphabets apart: they need different voices', () => {
    expect(plan('Сумка Олени Dell Latitude', clips('сумка'))).toEqual([
      'сумка',
      '<Олени>',
      '<Dell Latitude>',
    ]);
  });

  it('is silent for a text without words', () => {
    expect(plan(' … ', clips())).toEqual([]);
  });
});

describe('the recordings of the site', () => {
  const recorded: Clips = new Map(Object.entries(index));

  it('plays each first-use instruction as one recording even before sign-in', () => {
    const prompts = [
      uk.assistantSwitch.hintVoice,
      uk.assistantSwitch.hintTouchExample.replace('{{name}}', uk.home.accountYes),
      uk.dictation.ask.replace('{{name}}', uk.auth.email),
      uk.dictation.sendForm.replace('{{button}}', uk.auth.askForCode),
      uk.dictation.sendFormTouch.replace('{{button}}', uk.auth.askForCode),
      uk.dictation.confirmWarning,
      uk.narrator.searchKeys,
    ];
    for (const prompt of prompts) {
      for (const sentence of prompt.split(/(?<=\.)\s+/)) {
        expect(stepsOf(sentence, recorded), sentence).toEqual([{ clip: expect.any(String) }]);
      }
    }
  });

  it('are found by the addresses the script gives them', () => {
    const lost = [...recorded].filter(([key, clip]) => {
      // A sign between words of an address stood inside a word.
      const steps = stepsOf(key.replace(/ ([._/:,-]) /g, '$1'), recorded);
      // Names of letters and signs are looked up directly, and a letter alone gets its name.
      return (
        !key.startsWith('#') &&
        key.length > 1 &&
        !(steps.length === 1 && 'clip' in steps[0] && steps[0].clip === clip)
      );
    });
    expect(lost).toEqual([]);
  });

  it('name every sign that somebody may type', () => {
    const signs = Object.keys(uk.narrator.characters);
    expect(signs.filter((name) => !recorded.has(name))).toEqual([]);
  });

  it('uses the letter recordings between the confirmation and the next instruction', () => {
    const spoken = 'Записано: i, a, крапка, b, 2, равлик, g, m, a, i, l, крапка, c, o, m.';
    const hint = uk.dictation.sendForm.replace('{{button}}', uk.auth.askForCode);
    const steps = liveStepsOf(`${spoken} ${hint}`, recorded);
    const played = steps.flatMap((step) => ('whole' in step ? step.steps : [step]));
    expect(played.filter((step) => 'text' in step)).toEqual([]);
    const names = [
      'записано',
      '#i',
      '#a',
      'крапка',
      '#b',
      '2',
      'равлик',
      '#g',
      '#m',
      '#a',
      '#i',
      '#l',
      'крапка',
      '#c',
      '#o',
      '#m',
    ];
    expect(
      played.flatMap((step) => ('clip' in step ? [step.clip] : [])).slice(0, names.length),
    ).toEqual(names.map((name) => recorded.get(name)));
    expect(played.at(-1)).toEqual(stepsOf(hint, recorded)[0]);
  });

  it('hold every sentence of the site whole, also those whose key ends with "Words"', () => {
    // What people say to the site is never read aloud.
    const heard =
      /^(voice\.(commands|examples|foreignWords|heard)|dictation\.(commands|email|numbers|marks|capital)|latin|language)\b|English$/;
    const textsOf = (node: unknown, path = ''): string[] => {
      if (heard.test(path)) return [];
      if (typeof node === 'string') return [node];
      if (typeof node !== 'object' || node === null || Array.isArray(node)) return [];
      return Object.entries(node).flatMap(([key, child]) =>
        textsOf(child, path ? `${path}.${key}` : key),
      );
    };
    const pieces = textsOf(uk)
      .flatMap((text) => text.split(/\{\{.*?\}\}/))
      .flatMap((text) => text.match(/.+?(?:[.!?…]+»?(?=\s|$)|$)/gs) ?? [])
      .filter((piece) => /\p{L}{2}/u.test(piece));
    expect(pieces.length).toBeGreaterThan(1000);
    expect(pieces.filter((piece) => stepsOf(piece, recorded).some((s) => 'text' in s))).toEqual([]);
    const cut = pieces.filter(
      (piece) => stepsOf(piece, recorded).filter((s) => 'clip' in s).length > 1,
    );
    expect(cut).toEqual([]);
  });

  it('name a button with its digit in one piece, and a live name after it', () => {
    for (let digit = 1; digit < 10; digit++) {
      expect(stepsOf(`Кнопка ${digit}`, recorded)).toHaveLength(1);
    }
    expect(liveStepsOf('Кнопка 3: «Аня».', recorded)).toMatchObject([
      { clip: recorded.get('кнопка 3') },
      { pause: 120 },
      { text: 'Аня' },
    ]);
  });

  it('leave a name of single words on a button to the live voice', () => {
    for (const name of ['Весь дім', 'Тестова конфігурація 1', 'Ключі Ані']) {
      const [, , said] = liveStepsOf(`Кнопка 2: «${name}».`, recorded);
      expect(said).toMatchObject({ text: `«${name}».`, otherwise: expect.any(Array) });
    }
  });

  it('make up what the site says', () => {
    const said =
      'Крок 3: «Мої пристрої», посилання, поточна сторінка. 24 груд. 2026 р., 13:17. 5,50 USD.';
    expect(stepsOf(said, recorded).filter((step) => 'text' in step)).toEqual([]);
  });
});

describe('liveStepsOf', () => {
  it('keeps a longer break between an explanation and the available actions', () => {
    const steps = liveStepsOf('Модель.\n\nКнопка.', clips('модель', 'кнопка'));
    expect(steps).toContainEqual({ pause: 650 });
  });
  const known = clips('відповідь підтримки', 'натисніть', 'кнопку', 'і', 'тримайте', 'її');
  const live = (text: string) => plan(text, known, liveStepsOf);

  it('keeps a text that is recorded in large pieces, with a name in it', () => {
    expect(live('Відповідь підтримки: «Аня».')).toEqual(['відповідь підтримки', '|', '<Аня>']);
  });

  it('takes a sentence of single words as a whole and remembers what to do without a voice', () => {
    const steps = liveStepsOf('Відповідь підтримки. Натисніть кнопку і тримайте її!', known);
    expect(written(steps)).toEqual([
      'відповідь підтримки',
      '||',
      '<Натисніть кнопку і тримайте її!>',
    ]);
    const whole = steps.at(-1) as { otherwise: readonly Step[] };
    expect(written(whole.otherwise)).toEqual(['натисніть', 'кнопку', 'і', 'тримайте', 'її']);
  });

  it('makes a longer pause before the next button than inside it', () => {
    const buttons = clips('кнопка 1', 'кнопка 2', 'профіль', 'мої речі', 'увага');
    const steps = liveStepsOf('Увага. Мої речі. Кнопка 1: «Профіль». Кнопка 2: «Аня».', buttons);
    expect(
      steps.map((s) => ('pause' in s ? s.pause : 'clip' in s ? s.clip : 'text' in s && s.text)),
    ).toEqual([
      'увага',
      280,
      'мої речі',
      450,
      'кнопка 1',
      120,
      'профіль',
      450,
      'кнопка 2',
      120,
      'Аня',
    ]);
  });

  it('leaves out the zeros that nobody says in a price and in a time', () => {
    const numbers = clips('5', '7', '36', 'usd', 'ціна');
    expect(plan('5,00\u00a0USD', numbers, stepsOf)).toEqual(['5', 'usd']);
    expect(plan('07:36', numbers, stepsOf)).toEqual(['7', '36']);
    expect(liveStepsOf('Ціна 5,00 USD.', numbers)[0]).toMatchObject({ whole: 'Ціна 5 USD.' });
  });

  it('keeps a short instruction together even when all three words have recordings', () => {
    expect(live('Натисніть і тримайте.')).toEqual(['<Натисніть і тримайте.>']);
  });

  it('does not put a name of two single words into a recorded sentence', () => {
    expect(live('Відповідь підтримки «кнопку тримайте».')).toEqual([
      '<Відповідь підтримки «кнопку тримайте».>',
    ]);
  });

  it('cuts a long sentence at its signs, so that the first words come soon', () => {
    const part = 'натисніть кнопку і тримайте її десять секунд';
    expect(live(`${part}, ${part}: ${part}, ${part}.`)).toEqual([
      `<${part}, ${part}:>`,
      '|',
      `<${part}, ${part}.>`,
    ]);
  });

  it('does not touch what is read letter by letter', () => {
    expect(live('а, н, а, н, а')).toEqual(['#а', '|', '#н', '|', '#а', '|', '#н', '|', '#а']);
  });

  it('gives numbers without the space inside them', () => {
    expect(live('Їм треба аж 10\u00a0000 гривень завтра')).toEqual([
      '{<Їм треба аж 10000 гривень завтра>}',
    ]);
  });

  describe('with a number in it', () => {
    const numbers = clips('ціна', 'натисніть', 'кнопку', '5', '50', 'usd', '7', 'і', 'в');

    it('keeps the parts of its sentence together: a part of a sum is another sum', () => {
      const steps = liveStepsOf('Натисніть кнопку. Ціна 50 USD! Натисніть.', numbers);
      expect(written(steps)).toEqual([
        'натисніть',
        'кнопку',
        '||',
        '{ціна 50 usd}',
        '||',
        'натисніть',
      ]);
      expect(steps[3]).toMatchObject({ whole: 'Ціна 50 USD!' });
    });

    it('keeps a code together that is read by digits', () => {
      const steps = liveStepsOf('5, 7, 5', numbers);
      expect(written(steps)).toEqual(['{5 | 7 | 5}']);
      expect(steps[0]).toMatchObject({ whole: '5, 7, 5' });
    });

    it('does so also where nobody can say the sentence as a whole', () => {
      const [step] = liveStepsOf('Натисніть 5 і 7 і 50 і 5.', numbers);
      const { otherwise } = step as { otherwise: readonly Step[] };
      expect(written(otherwise)).toEqual(['{натисніть 5 і 7 і 50 і 5}']);
    });
  });
});
