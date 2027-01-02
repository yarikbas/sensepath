import { FakeSpeech } from '../../../../testing/speech';
import { Clips } from './clips';
import { ClipPlayer, LiveSound, LiveVoice, RecordedSpeech } from './recorded-speech';

class FakePlayer implements ClipPlayer {
  supported = true;
  answer: 'played' | 'blocked' | 'missing' = 'played';
  instant = true;
  played: string[] = [];
  loaded: string[] = [];
  stopped = 0;
  done: () => void = () => undefined;
  /** Recordings that cannot be had. */
  lost: string[] = [];
  readyIn: Promise<void> | null = null;

  load(clip: string): void {
    this.loaded.push(clip);
  }
  async ready(clips: readonly string[], live?: LiveSound): Promise<boolean> {
    if (live) return (await live().catch(() => null)) !== null;
    await this.readyIn;
    return !clips.some((clip) => this.lost.includes(clip));
  }
  async play(clip: string, live?: LiveSound): Promise<'played' | 'blocked' | 'missing'> {
    if (live && (await live().catch(() => null)) === null) {
      return 'missing';
    }
    if (this.lost.includes(clip)) {
      return 'missing';
    }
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

  it('makes a pause between two phrases that follow each other, and none before an answer', async () => {
    vi.useFakeTimers();
    try {
      await speech.speak('Кнопка', 'uk-UA');
      const next = speech.speak('Мої пристрої', 'uk-UA');
      await vi.advanceTimersByTimeAsync(300);
      expect(player.played).toEqual(['кнопка']);
      await vi.advanceTimersByTimeAsync(200);
      expect(player.played).toEqual(['кнопка', 'мої пристрої']);
      await next;
      await vi.advanceTimersByTimeAsync(1_000);
      void speech.speak('Кнопка', 'uk-UA');
      await vi.advanceTimersByTimeAsync(10);
      expect(player.played).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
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

  describe('a sentence with a number', () => {
    const numbers: Clips = new Map(
      ['ціна', '5', '#,', '50', 'usd', 'кнопка', 'не вдалося'].map((key) => [key, key]),
    );
    const SUM = 'Кнопка. Ціна 5,50 USD.';
    let live: LiveVoice;

    beforeEach(() => {
      live = { say: async () => null };
      speech = new RecordedSpeech(
        browser,
        player,
        async () => numbers,
        live,
        () => 'Не вдалося',
      );
    });

    it('is read from recordings when all of them are there', async () => {
      await speech.speak(SUM, 'uk-UA');
      expect(player.played).toEqual(['кнопка', 'ціна', '5', '#,', '50', 'usd']);
    });

    it('is never read without a part of it: 5,50 is not 5', async () => {
      player.lost = ['50'];
      await speech.speak(SUM, 'uk-UA');
      expect(player.played).toEqual(['кнопка', 'не вдалося']);
      expect(player.loaded).toContain('не вдалося');
      expect(browser.said).toEqual([]);
    });

    it('is excused once in a phrase, however many of them there are', async () => {
      player.lost = ['5', '50'];
      await speech.speak('Ціна 5 USD. Кнопка. Ціна 50 USD.', 'uk-UA');
      expect(player.played).toEqual(['не вдалося', 'кнопка']);
      await speech.speak('Ціна 5 USD.', 'uk-UA');
      expect(player.played).toEqual(['не вдалося', 'кнопка', 'не вдалося']);
    });

    it('is said as a whole by the live voice instead', async () => {
      player.lost = ['50'];
      live.say = async () => new ArrayBuffer(1);
      await speech.speak('Кнопка. Ціна 50 USD.', 'uk-UA');
      expect(player.played).toEqual(['кнопка', '=Ціна 50 USD.']);
    });

    it('is said as a whole by the browser when only that has a voice', async () => {
      player.lost = ['50'];
      browser.voices = true;
      await speech.speak(SUM, 'uk-UA');
      expect(player.played).toEqual(['кнопка']);
      expect(browser.said).toEqual(['Ціна 5,50 USD.']);
    });

    it('is not tried again and again while the browser keeps the page silent', async () => {
      player.answer = 'blocked';
      await speech.speak('Ціна 5 USD. Ціна 50 USD.', 'uk-UA');
      expect(player.played).toEqual(['ціна']);
    });

    it('is not waited for without an end', async () => {
      vi.useFakeTimers();
      player.readyIn = new Promise(() => undefined);
      const spoken = speech.speak('Ціна 5,50 USD.', 'uk-UA');
      await vi.advanceTimersByTimeAsync(6_000);
      await spoken;
      vi.useRealTimers();
      expect(player.played).toEqual(['не вдалося']);
    });

    it('has nothing said in its place when it was stopped meanwhile', async () => {
      let go!: () => void;
      player.readyIn = new Promise((resolve) => (go = resolve));
      player.lost = ['50'];
      browser.voices = true;
      const spoken = speech.speak('Ціна 5,50 USD.', 'uk-UA');
      await new Promise((r) => setTimeout(r));
      speech.cancel();
      go();
      await spoken;
      await new Promise((r) => setTimeout(r));
      expect([player.played, browser.said]).toEqual([[], []]);
    });
  });

  describe('with a voice for any text', () => {
    let asked: string[];
    let live: LiveVoice;
    let works: boolean;

    beforeEach(() => {
      asked = [];
      works = true;
      live = {
        say: async (text) => {
          asked.push(text);
          return works ? new ArrayBuffer(1) : null;
        },
      };
      speech = new RecordedSpeech(browser, player, index, live);
    });

    it('says a name nobody has recorded', async () => {
      await speech.speak('Кнопка «Ключі Ані», мої пристрої', 'uk-UA');
      expect(player.played).toEqual(['кнопка', '=Ключі Ані', 'мої пристрої']);
      expect(player.loaded.slice(0, 3)).toEqual(['кнопка', 'мої пристрої', '=Ключі Ані']);
      expect(speech.heard).toBe(true);
    });

    it('asks for two sounds ahead, not for all of a long text', async () => {
      player.instant = false;
      void speech.speak('Аня. Боря. Віра. Галя.', 'uk-UA');
      await vi.waitFor(() => expect(player.played).toEqual(['=Аня']));
      expect(new Set(player.loaded)).toEqual(new Set(['=Аня', '=Боря']));
      speech.cancel();
    });

    it('leaves the name to the browser when it does not answer', async () => {
      works = false;
      browser.voices = true;
      await speech.speak('Кнопка «Аня»', 'uk-UA');
      expect(player.played).toEqual(['кнопка']);
      expect(browser.said).toEqual(['Аня']);
    });

    it('prepares the next phrase while this one sounds', async () => {
      player.instant = false;
      void speech.speak('Кнопка', 'uk-UA');
      await vi.waitFor(() => expect(player.played).toEqual(['кнопка']));
      await speech.prepare('Мої пристрої, «Аня».', 'uk-UA');
      expect(player.loaded).toEqual(['кнопка', 'мої пристрої', '=Аня']);
      expect(player.played).toEqual(['кнопка']);
      await speech.prepare('Devices', 'en-US');
      expect(player.loaded).toHaveLength(3);
      speech.cancel();
    });

    it('puts a sentence together from recordings when the live voice keeps the person waiting', async () => {
      vi.useFakeTimers();
      try {
        live.say = () => new Promise(() => undefined);
        void speech.speak('Кнопка, кнопка, кнопка, кнопка.', 'uk-UA');
        await vi.advanceTimersByTimeAsync(1_900);
        expect(player.played).toEqual([]);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(player.played.slice(0, 2)).toEqual(['кнопка', 'кнопка']);
      } finally {
        speech.cancel();
        vi.useRealTimers();
      }
    });

    it('tells that it is silent while it waits for a sound, though the phrase goes on', async () => {
      vi.useFakeTimers();
      try {
        let answer!: (sound: ArrayBuffer) => void;
        const sound = new Promise<ArrayBuffer>((resolve) => (answer = resolve));
        live.say = () => sound;
        player.instant = false;
        void speech.speak('«Аня»', 'uk-UA');
        await vi.advanceTimersByTimeAsync(300);
        expect([speech.isSpeaking(), speech.isWaiting()]).toEqual([true, false]);
        await vi.advanceTimersByTimeAsync(800);
        expect([speech.isSpeaking(), speech.isWaiting()]).toEqual([true, true]);
        answer(new ArrayBuffer(1));
        await vi.advanceTimersByTimeAsync(0);
        expect(player.played).toEqual(['=Аня']);
        expect(speech.isWaiting()).toBe(false);
      } finally {
        speech.cancel();
        vi.useRealTimers();
      }
    });

    it('is not asked for what is recorded', async () => {
      await speech.speak('Мої пристрої, кнопка.', 'uk-UA');
      expect(asked).toEqual([]);
    });

    it('gives Latin words to an English voice, and says them where there is none', async () => {
      Object.assign(browser, { hasVoice: async (lang: string) => lang === 'en-US' });
      await speech.speak('Кнопка «Dell»', 'uk-UA');
      expect([browser.said, asked]).toEqual([['Dell'], []]);
      Object.assign(browser, { hasVoice: async () => false });
      await speech.speak('Кнопка «Dell»', 'uk-UA');
      expect(player.played.at(-1)).toBe('=Dell');
    });

    it('says a new sentence as a whole, not word by word', async () => {
      await speech.speak('Мої пристрої. Кнопка на боці, кнопка а кнопка!', 'uk-UA');
      expect(player.played).toEqual(['мої пристрої', '=Кнопка на боці, кнопка а кнопка!']);
    });

    it('puts such a sentence together from words when nobody can say it', async () => {
      works = false;
      await speech.speak('Кнопка, кнопка, кнопка, кнопка.', 'uk-UA');
      expect(player.played).toEqual(['кнопка', 'кнопка', 'кнопка', 'кнопка']);
    });

    it('uses a single browser utterance when the live voice is unavailable', async () => {
      works = false;
      browser.voices = true;
      const sentence = 'Кнопка на боці, кнопка а кнопка!';
      await speech.speak(sentence, 'uk-UA');
      expect(player.played).toEqual([]);
      expect(browser.said).toEqual([sentence]);
      expect(browser.langs).toEqual(['uk-UA']);
    });

    it('says nothing in place of a sentence that was stopped', async () => {
      player.instant = false;
      const spoken = speech.speak('Кнопка, кнопка, кнопка, кнопка.', 'uk-UA');
      await vi.waitFor(() => expect(player.played).toHaveLength(1));
      player.answer = 'missing';
      speech.cancel();
      player.done();
      await spoken;
      await new Promise((r) => setTimeout(r, 200));
      expect(player.played).toEqual(['=Кнопка, кнопка, кнопка, кнопка.']);
    });
  });
});
