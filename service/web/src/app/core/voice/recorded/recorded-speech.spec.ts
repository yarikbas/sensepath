import { FakeSpeech } from '../../../../testing/speech';
import { Clips } from './clips';
import { ClipPlayer, RecordedSpeech } from './recorded-speech';

class FakePlayer implements ClipPlayer {
  supported = true;
  answer: 'played' | 'blocked' | 'missing' = 'played';
  instant = true;
  played: string[] = [];
  loaded: string[] = [];
  stopped = 0;
  done: () => void = () => undefined;

  load(clip: string): void {
    this.loaded.push(clip);
  }
  play(clip: string): Promise<'played' | 'blocked' | 'missing'> {
    this.played.push(clip);
    return this.instant
      ? Promise.resolve(this.answer)
      : new Promise((r) => (this.done = () => r(this.answer)));
  }
  stop(): void {
    this.stopped++;
  }
}

describe('RecordedSpeech', () => {
  const known: Clips = new Map(
    ['мої пристрої', 'кнопка', '#а', '#н', '#я'].map((key) => [key, key]),
  );
  let browser: FakeSpeech;
  let player: FakePlayer;
  let index: () => Promise<Clips>;
  let speech: RecordedSpeech;

  beforeEach(() => {
    browser = new FakeSpeech();
    browser.instant = true;
    browser.heard = false;
    browser.voices = false;
    player = new FakePlayer();
    index = vi.fn(async () => known);
    speech = new RecordedSpeech(browser, player, index);
  });

  it('plays recordings of a Ukrainian text', async () => {
    expect(speech.heard).toBe(false);
    await speech.speak('Мої пристрої, кнопка.', 'uk-UA');
    expect(player.played).toEqual(['мої пристрої', 'кнопка']);
    expect(player.loaded).toEqual(['мої пристрої', 'кнопка']);
    expect(browser.said).toEqual([]);
    expect(speech.heard).toBe(true);
    expect(speech.isSpeaking()).toBe(false);
  });

  it('leaves other languages to the browser', async () => {
    await speech.speak('My devices', 'en-US');
    expect(browser.said).toEqual(['My devices']);
    expect(index).not.toHaveBeenCalled();
  });

  it('leaves out a word without a recording when the browser has no voice, and never spells it', async () => {
    await speech.speak('Кнопка «Аня», мої пристрої', 'uk-UA');
    expect(player.played).toEqual(['кнопка', 'мої пристрої']);
    expect(browser.said).toEqual([]);
  });

  it('gives Latin words to an English voice', async () => {
    Object.assign(browser, { hasVoice: async (lang: string) => lang === 'en-US' });
    await speech.speak('Кнопка «Аня Dell»', 'uk-UA');
    expect([browser.said, browser.langs]).toEqual([['Dell'], ['en-US']]);
  });

  it('lets the browser say a word without a recording when it can', async () => {
    browser.voices = true;
    await speech.speak('Кнопка «Аня»', 'uk-UA');
    expect(player.played).toEqual(['кнопка']);
    expect(browser.said).toEqual(['Аня']);
  });

  it('has a Ukrainian voice in every browser that can play sound', async () => {
    expect(await speech.hasVoice('uk-UA')).toBe(true);
    expect(await speech.hasVoice('en-US')).toBe(false);
    player.supported = false;
    expect(await speech.hasVoice('uk-UA')).toBe(false);
  });

  it('falls back to the browser when the recordings cannot be found, and looks for them again', async () => {
    index = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(known);
    speech = new RecordedSpeech(browser, player, index);
    await speech.speak('Кнопка', 'uk-UA');
    expect(browser.said).toEqual(['Кнопка']);
    await speech.speak('Кнопка', 'uk-UA');
    expect(player.played).toEqual(['кнопка']);
  });

  it('gives up while the browser keeps the page silent', async () => {
    player.answer = 'blocked';
    await speech.speak('Мої пристрої, кнопка.', 'uk-UA');
    expect(player.played).toEqual(['мої пристрої']);
    expect(speech.heard).toBe(false);
  });

  it('goes on when one recording is missing', async () => {
    player.answer = 'missing';
    await speech.speak('Мої пристрої, кнопка.', 'uk-UA');
    expect(player.played).toEqual(['мої пристрої', 'кнопка']);
    expect(speech.heard).toBe(false);
  });

  it('stops at once and says nothing more', async () => {
    player.instant = false;
    const spoken = speech.speak('Мої пристрої, кнопка.', 'uk-UA');
    expect(speech.isSpeaking()).toBe(true);
    await vi.waitFor(() => expect(player.played).toHaveLength(1));
    speech.cancel();
    await spoken;
    expect(speech.isSpeaking()).toBe(false);
    expect(browser.cancelled).toBeGreaterThan(0);
    player.done();
    await new Promise((r) => setTimeout(r, 200));
    expect(player.played).toEqual(['мої пристрої']);
  });

  it('replaces the phrase that is being read', async () => {
    player.instant = false;
    const first = speech.speak('Мої пристрої', 'uk-UA');
    await vi.waitFor(() => expect(player.played).toHaveLength(1));
    const second = speech.speak('Кнопка', 'uk-UA');
    await first;
    await vi.waitFor(() => expect(player.played).toEqual(['мої пристрої', 'кнопка']));
    expect(speech.isSpeaking()).toBe(true);
    player.done();
    await second;
    expect(speech.isSpeaking()).toBe(false);
  });
});
