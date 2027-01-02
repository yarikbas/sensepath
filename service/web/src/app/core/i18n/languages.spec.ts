import en from '../../../../public/i18n/en.json';
import uk from '../../../../public/i18n/uk.json';
import { QuestionMatcher } from '../assistant/question-matcher';

/** Words of a language on the left, what they mean on the right: each language has its own. */
const WORDS = [
  'narrator.characters',
  'dictation.numbers',
  'dictation.marks',
  'dictation.email',
  'dictation.edit.names',
  'dictation.edit.places',
  'latin',
  'voice.examples',
  'voice.heard',
];

type Texts = Record<string, unknown>;

function flat(texts: Texts, path = ''): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(texts).flatMap(([key, value]) => {
      const here = path ? `${path}.${key}` : key;
      return typeof value === 'object' && !Array.isArray(value) && !WORDS.includes(here)
        ? Object.entries(flat(value as Texts, here))
        : [[here, value]];
    }),
  );
}

describe('the languages of the site', () => {
  const [ours, theirs] = [flat(uk), flat(en)];

  it('have the same texts', () => {
    expect(Object.keys(theirs).sort()).toEqual(Object.keys(ours).sort());
  });

  it('put the same values into them', () => {
    const values = (text: unknown) =>
      [...new Set(JSON.stringify(text).match(/\{\{\s*\w+\s*\}\}/g))].sort();
    const different = Object.keys(ours).filter(
      (key) => !WORDS.includes(key) && String(values(ours[key])) !== String(values(theirs[key])),
    );
    expect(different).toEqual([]);
  });

  it('have no Ukrainian left in English', () => {
    const left = Object.entries(theirs).filter(
      ([key, text]) =>
        key !== 'latin' && /[а-яіїєґ]/i.test(JSON.stringify(text).replace(en.siteVoice.uk, '')),
    );
    expect(left.map(([key]) => key)).toEqual([]);
  });

  it('find the answer to every English question', () => {
    const { questions, fillerWords, questionWords } = en.assistant;
    const matcher = new QuestionMatcher(questions, fillerWords, questionWords);
    const wrong = Object.entries(questions).flatMap(([id, { title, ask }]) =>
      [title, ...ask].filter((text) => matcher.find(text).answer !== id).map((t) => [id, t]),
    );
    expect(wrong).toEqual([]);
  });

  it('take an English question for a question and a command for a command', () => {
    const { questions, fillerWords, questionWords } = en.assistant;
    const matcher = new QuestionMatcher(questions, fillerWords, questionWords);
    expect(matcher.isQuestion('please tell me how to pair a device')).toBe(true);
    expect(matcher.isQuestion('my devices')).toBe(false);
  });

  it('do not use one voice command for two things in English', () => {
    const phrases = Object.entries(en.voice.commands).flatMap(([id, list]) =>
      list.map((phrase) => ({ id, phrase })),
    );
    // The same words name a page of the user mode and one of the helper mode.
    const allowed = ['models'];
    const twice = phrases.filter(
      ({ id, phrase }) =>
        !allowed.includes(phrase) && phrases.some((p) => p.phrase === phrase && p.id !== id),
    );
    expect(twice).toEqual([]);
  });
});
