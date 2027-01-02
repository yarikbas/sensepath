import uk from '../../../../public/i18n/uk.json';
import { QuestionMatcher } from './question-matcher';

const { questions, fillerWords, questionWords } = uk.assistant;

describe('QuestionMatcher', () => {
  const matcher = new QuestionMatcher(questions, fillerWords, questionWords);

  it('finds every prepared question by its title and by each of its other wordings', () => {
    const wrong = Object.entries(questions).flatMap(([id, q]) =>
      [q.title, ...q.ask].filter((text) => matcher.find(text).answer !== id),
    );
    expect(wrong).toEqual([]);
  });

  it.each([
    ['Підкажи, будь ласка, як мені прив’язати свій новий пристрій?', 'pairDevice'],
    ['забув пароль від сайту', 'password'],
    ['як додати фотографії', 'photos'],
    ['скільки коштує підписка', 'price'],
    ['Як оновити свій пристрій', 'loadConfiguration'],
    ['хто побачить мої фото', 'photoPrivacy'],
    ['чи працює без інтернету', 'offline'],
    ['як навчити свою модель', 'train'],
    ['як змінити гучність', 'settings'],
    ['як видалити свій акаунт', 'deleteAccount'],
    ['що таке конфігурація', 'configuration'],
    ['чи впізнає він гроші', 'notYet'],
  ])('understands "%s"', (text, id) => {
    expect(matcher.find(text).answer).toBe(id);
  });

  it.each(['яка погода', 'як зварити борщ', 'як навчити собаку', 'головна', '?', ''])(
    'does not pretend to know "%s"',
    (text) => {
      expect(matcher.find(text).answer).toBeNull();
    },
  );

  it('offers at most three close questions when none fits well', () => {
    const { answer, similar } = matcher.find('фото для конфігурації');
    expect(answer).toBeNull();
    expect(similar.length).toBeGreaterThan(0);
    expect(similar.length).toBeLessThanOrEqual(3);
    expect(similar).toContain('configuration');
    expect(matcher.find('яка погода').similar).toEqual([]);
  });

  it('tells a question from a command', () => {
    expect(matcher.isQuestion('як навчити модель')).toBe(true);
    expect(matcher.isQuestion('Скажи, будь ласка, де взяти код')).toBe(true);
    expect(matcher.isQuestion('мої пристрої')).toBe(false);
    expect(matcher.isQuestion('')).toBe(false);
  });
});
