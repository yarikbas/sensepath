import { subjectOf } from './subject';

describe('subjectOf', () => {
  it('takes the first sentence', () => {
    expect(subjectOf('  Пристрій мовчить. Я вже вмикав його двічі.')).toBe('Пристрій мовчить');
    expect(subjectOf('Чому він мовчить? Допоможіть')).toBe('Чому він мовчить?');
    expect(subjectOf('Не чує мене\nі не каже нічого')).toBe('Не чує мене');
    expect(subjectOf('Версія 1.2 не працює')).toBe('Версія 1.2 не працює');
  });

  it('cuts a long one between words', () => {
    const subject = subjectOf(
      'пристрій перестав говорити після того як я вчора завантажив нову конфігурацію, а потім вимкнув',
    );
    expect(subject).toBe('пристрій перестав говорити після того як я вчора завантажив нову…');
    expect(subjectOf('а'.repeat(400))).toBe(`${'а'.repeat(70)}…`);
  });
});
