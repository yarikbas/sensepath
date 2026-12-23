import { WebSpeechInput, WebSpeechOutput } from './web-speech';

class FakeRecognition {
  static instances: FakeRecognition[] = [];
  lang = '';
  continuous = false;
  interimResults = true;
  started = 0;
  stopped = 0;
  onresult: ((e: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  constructor() {
    FakeRecognition.instances.push(this);
  }
  start() {
    this.started++;
  }
  stop() {
    this.stopped++;
  }
  say(text: string, isFinal = true) {
    const result = Object.assign([{ transcript: text }], { isFinal });
    this.onresult?.({ resultIndex: 0, results: [result] });
  }
}

describe('WebSpeechInput', () => {
  beforeEach(() => (FakeRecognition.instances = []));
  afterEach(() => vi.useRealTimers());

  it('is unsupported when the browser has no SpeechRecognition', () => {
    expect(new WebSpeechInput({}).supported).toBe(false);
  });

  it('emits final transcripts only', () => {
    const input = new WebSpeechInput({ webkitSpeechRecognition: FakeRecognition });
    const heard: string[] = [];
    const sub = input.listen('uk-UA').subscribe((t) => heard.push(t));
    const rec = FakeRecognition.instances[0];
    expect(rec.lang).toBe('uk-UA');
    expect(rec.continuous).toBe(true);
    rec.say('голо', false);
    rec.say('головна');
    expect(heard).toEqual(['головна']);
    sub.unsubscribe();
    expect(rec.stopped).toBe(1);
  });

  it('waits longer and longer after a failure and gives up after the third in a row', () => {
    vi.useFakeTimers();
    const input = new WebSpeechInput({ SpeechRecognition: FakeRecognition });
    let error: unknown;
    input.listen('uk-UA').subscribe({ error: (e) => (error = e) });
    const rec = FakeRecognition.instances[0];
    const fail = () => {
      rec.onerror?.({ error: 'network' });
      rec.onend?.();
    };

    fail();
    expect(rec.started).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(rec.started).toBe(2);
    fail();
    vi.advanceTimersByTime(1000);
    expect(rec.started).toBe(2);
    vi.advanceTimersByTime(1000);
    expect(rec.started).toBe(3);
    expect(error).toBeUndefined();

    fail();
    expect(error).toBe('network');
    vi.advanceTimersByTime(60_000);
    expect(rec.started).toBe(3);
  });

  it('counts failures anew once it has heard something', () => {
    vi.useFakeTimers();
    const input = new WebSpeechInput({ SpeechRecognition: FakeRecognition });
    let error: unknown;
    input.listen('uk-UA').subscribe({ error: (e) => (error = e) });
    const rec = FakeRecognition.instances[0];
    for (let i = 0; i < 5; i++) {
      rec.onerror?.({ error: 'network' });
      rec.onend?.();
      vi.advanceTimersByTime(1000);
      rec.say('головна');
    }
    expect(error).toBeUndefined();
    expect(rec.started).toBe(6);
  });

  it('does not come back on after it was turned off during the wait', () => {
    vi.useFakeTimers();
    const input = new WebSpeechInput({ SpeechRecognition: FakeRecognition });
    const sub = input.listen('uk-UA').subscribe();
    const rec = FakeRecognition.instances[0];
    rec.onerror?.({ error: 'network' });
    rec.onend?.();
    sub.unsubscribe();
    vi.advanceTimersByTime(60_000);
    expect(rec.started).toBe(1);
  });

  it('restarts at once after the browser stops on silence, but not after unsubscribe', () => {
    const input = new WebSpeechInput({ SpeechRecognition: FakeRecognition });
    const sub = input.listen('uk-UA').subscribe();
    const rec = FakeRecognition.instances[0];
    rec.onerror?.({ error: 'no-speech' });
    rec.onend?.();
    expect(rec.started).toBe(2);
    sub.unsubscribe();
    rec.onend?.();
    expect(rec.started).toBe(2);
  });

  it('fails the stream when microphone access is denied', () => {
    const input = new WebSpeechInput({ SpeechRecognition: FakeRecognition });
    let error: unknown;
    input.listen('uk-UA').subscribe({ error: (e) => (error = e) });
    FakeRecognition.instances[0].onerror?.({ error: 'not-allowed' });
    expect(error).toBe('not-allowed');
  });
});

describe('WebSpeechOutput', () => {
  it('speaks in the requested language and cancels the previous phrase', () => {
    const spoken: { text: string; lang: string }[] = [];
    let cancels = 0;
    const synth = {
      speaking: false,
      cancel: () => cancels++,
      speak: (u: { text: string; lang: string }) => spoken.push(u),
    };
    class Utterance {
      lang = '';
      rate = 1;
      constructor(public text: string) {}
    }
    const output = new WebSpeechOutput({
      speechSynthesis: synth,
      SpeechSynthesisUtterance: Utterance,
    });
    output.speak('Слухаю', 'uk-UA');
    expect(cancels).toBe(1);
    expect(spoken[0]).toMatchObject({ text: 'Слухаю', lang: 'uk-UA' });
    expect(output.isSpeaking()).toBe(false);
  });

  it('tells when a phrase has ended, been cancelled or failed', async () => {
    const spoken: { onend?: () => void; onerror?: () => void }[] = [];
    const output = new WebSpeechOutput({
      speechSynthesis: {
        speaking: true,
        cancel: () => undefined,
        speak: (u: never) => spoken.push(u),
      },
      SpeechSynthesisUtterance: class {},
    });
    const read = output.speak('один', 'uk-UA');
    const cancelled = output.speak('два', 'uk-UA');
    spoken[0].onend?.();
    spoken[1].onerror?.();
    await expect(Promise.all([read, cancelled])).resolves.toBeDefined();
  });

  it('is a silent no-op without speechSynthesis', async () => {
    const output = new WebSpeechOutput({});
    expect(output.supported).toBe(false);
    await expect(output.speak('x', 'uk-UA')).resolves.toBeUndefined();
  });

  it('knows whether there is a voice for a language, also when the list comes late', async () => {
    let voices: { lang: string }[] = [];
    const output = new WebSpeechOutput({
      speechSynthesis: { speaking: false, getVoices: () => voices },
      SpeechSynthesisUtterance: class {},
    });
    const answer = output.hasVoice('uk-UA');
    voices = [{ lang: 'en-US' }, { lang: 'uk_UA' }];
    expect(await answer).toBe(true);
    voices = [{ lang: 'en-US' }];
    expect(await output.hasVoice('uk-UA')).toBe(false);
    expect(await new WebSpeechOutput({}).hasVoice('uk-UA')).toBe(false);
  });
});
