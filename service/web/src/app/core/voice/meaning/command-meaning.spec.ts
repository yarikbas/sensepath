import { TestBed } from '@angular/core/testing';
import { FakePhraseVectors } from '../../../../testing/phrase-vectors';
import en from '../../../../../public/i18n/en.json';
import uk from '../../../../../public/i18n/uk.json';
import { CommandMeaning } from './command-meaning';
import { PHRASE_VECTORS } from './phrase-vectors';

describe('CommandMeaning', () => {
  const examples = { billing: ['оплата'], none: ['котра година'] };
  let vectors: FakePhraseVectors;
  let meaning: CommandMeaning;

  beforeEach(() => {
    vectors = new FakePhraseVectors();
    TestBed.configureTestingModule({
      providers: [{ provide: PHRASE_VECTORS, useValue: vectors }],
    });
    meaning = TestBed.inject(CommandMeaning);
  });

  it('finds nothing until it is ready', async () => {
    expect(await meaning.find('оплата', () => true)).toEqual([]);
    await meaning.prepare('uk', examples);
    expect(meaning.ready).toBe(true);
    expect(await meaning.find('оплата', () => true)).toEqual(['billing']);
  });

  it('learns the examples once', async () => {
    await Promise.all([meaning.prepare('uk', examples), meaning.prepare('uk', examples)]);
    await meaning.prepare('uk', examples);
    expect(vectors.asked).toBe(1);
  });

  it('tries again after a failure', async () => {
    vi.spyOn(vectors, 'of').mockRejectedValueOnce(new Error('offline'));
    await meaning.prepare('uk', examples);
    expect(meaning.ready).toBe(false);
    await meaning.prepare('uk', examples);
    expect(meaning.ready).toBe(true);
  });

  it('does not load anything for a language the model does not know', async () => {
    vi.spyOn(vectors, 'supports').mockReturnValue(false);
    await meaning.prepare('en', examples);
    expect(vectors.asked).toBe(0);
  });

  it('has examples only for what can be done', () => {
    const known = [...Object.keys(uk.voice.commands), 'form', 'where', 'none'];
    for (const { voice } of [uk, en]) {
      expect(Object.keys(voice.examples).filter((id) => !known.includes(id))).toEqual([]);
    }
  });
});
