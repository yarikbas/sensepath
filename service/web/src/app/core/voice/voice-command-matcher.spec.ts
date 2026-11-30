import { VoiceCommandMatcher, normalizeTranscript } from './voice-command-matcher';

describe('normalizeTranscript', () => {
  it('lower-cases, strips punctuation and collapses spaces', () => {
    expect(normalizeTranscript('  Мій   Профіль!  ')).toBe('мій профіль');
  });

  it('unifies apostrophe variants', () => {
    expect(normalizeTranscript('Ім’я')).toBe("ім'я");
    expect(normalizeTranscript('імʼя')).toBe("ім'я");
  });
});

describe('VoiceCommandMatcher', () => {
  const matcher = new VoiceCommandMatcher({
    home: ['головна', 'на головну'],
    profile: ['профіль', 'мій профіль'],
    login: ['увійти'],
    logout: ['вийти'],
    readPage: ['прочитай', 'прочитай сторінку'],
    help: ['допомога'],
  });

  it('matches an exact phrase', () => {
    expect(matcher.match('Головна')).toBe('home');
  });

  it('matches a phrase inside a longer sentence', () => {
    expect(matcher.match('будь ласка відкрий мій профіль')).toBe('profile');
  });

  it('matches whole words only', () => {
    // "увійти" must not be confused with "вийти"
    expect(matcher.match('увійти')).toBe('login');
    expect(matcher.match('вийти')).toBe('logout');
  });

  it('prefers the longest matching phrase', () => {
    const m = new VoiceCommandMatcher({ readPage: ['прочитай сторінку'], help: ['прочитай'] });
    expect(m.match('прочитай сторінку')).toBe('readPage');
  });

  it('returns null when nothing matches', () => {
    expect(matcher.match('яка сьогодні погода')).toBeNull();
    expect(matcher.match('   ')).toBeNull();
  });
});
