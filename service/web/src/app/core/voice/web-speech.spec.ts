import { BehaviorSubject } from 'rxjs';
import { WebSpeechInput, WebSpeechOutput } from './web-speech';

class FakeRecognition {
  static instances: FakeRecognition[] = [];
  lang = '';
  continuous = false;
  interimResults = true;
  started = 0;
  stopped = 0;
  onspeechstart?: () => void;
  onaudiostart?: () => void;
  onaudioend?: () => void;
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
  abort() {
    this.onerror?.({ error: 'aborted' });
    this.onend?.();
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

  it('waits for microphone capture and ignores late events after stopping', () => {
    const input = new WebSpeechInput({ webkitSpeechRecognition: FakeRecognition });
    const capture = vi.fn();
    const sub = input.listen('uk-UA', capture).subscribe();
    const rec = FakeRecognition.instances[0];
    expect(capture).not.toHaveBeenCalled();
    rec.onaudiostart?.();
    rec.onaudioend?.();
    sub.unsubscribe();
    rec.onaudiostart?.();
    expect(capture.mock.calls).toEqual([[true], [false]]);
  });

  it('retries without hints when the recognition backend rejects them', () => {
    class Recognizer extends FakeRecognition {
      phrases: object[] = [];
    }
    class Phrase {
      constructor(
        readonly text: string,
        readonly boost: number,
      ) {}
    }
    const input = new WebSpeechInput({
      SpeechRecognition: Recognizer,
      SpeechRecognitionPhrase: Phrase,
    });
    const hints = new BehaviorSubject(['fill in the form']);
    const sub = input.listen('en-US', undefined, undefined, hints).subscribe();
    const rec = FakeRecognition.instances[0] as Recognizer;
    expect(rec.phrases).toEqual([new Phrase('fill in the form', 2)]);
    hints.next(['spell it']);
    expect(rec.started).toBe(1);
    expect(rec.phrases).toEqual([new Phrase('spell it', 2)]);
    rec.onerror?.({ error: 'phrases-not-supported' });
    rec.onerror?.({ error: 'phrases-not-supported' });
    rec.onend?.();
    hints.next(['read the field']);
    expect(rec.phrases).toEqual([]);
    expect(rec.started).toBe(2);
    sub.unsubscribe();
    expect(hints.observed).toBe(false);
    const next = input.listen('en-US', undefined, undefined, hints).subscribe();
    expect((FakeRecognition.instances[1] as Recognizer).phrases).toEqual([]);
    next.unsubscribe();
    const other = input.listen('uk-UA', undefined, undefined, hints).subscribe();
    expect((FakeRecognition.instances[2] as Recognizer).phrases).toHaveLength(1);
    other.unsubscribe();
  });

  it('offers at most three hypotheses and emits a single final result', () => {
    const input = new WebSpeechInput({ webkitSpeechRecognition: FakeRecognition });
    const select = vi.fn((_first: string, other: string[]) => other[0]);
    const heard = vi.fn();
    const sub = input.listen('en-US', undefined, select).subscribe(heard);
    const rec = FakeRecognition.instances[0];
    const result = Object.assign(
      ['spall it', 'spell it', 'spill it', 'other'].map((transcript) => ({ transcript })),
      { isFinal: true },
    );
    rec.onresult?.({ resultIndex: 0, results: [result] });
    expect(select).toHaveBeenCalledWith('spall it', ['spell it', 'spill it']);
    expect(heard).toHaveBeenCalledExactlyOnceWith('spell it');
    sub.unsubscribe();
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

  it('signals an empty final once after speech, without emitting a command', () => {
    const input = new WebSpeechInput({ SpeechRecognition: FakeRecognition });
    const missed = vi.fn();
    const command = vi.fn();
    input.unrecognized.subscribe(missed);
    const sub = input.listen('en-US').subscribe(command);
    const [rec] = FakeRecognition.instances;
    rec.say('');
    rec.onspeechstart?.();
    rec.say('', false);
    expect(missed).not.toHaveBeenCalled();
    rec.say(' ');
    rec.say('');
    expect(missed).toHaveBeenCalledTimes(1);
    expect(command).not.toHaveBeenCalled();
    sub.unsubscribe();
  });

  it('drops late results from a stopped microphone and empty transcripts', () => {
    const input = new WebSpeechInput({ SpeechRecognition: FakeRecognition });
    const unfinished = vi.fn();
    input.unfinished.subscribe(unfinished);
    const sub = input.listen('uk-UA').subscribe();
    const [rec] = FakeRecognition.instances;
    rec.say('  ', false);
    sub.unsubscribe();
    rec.say('стоп', false);
    expect(unfinished).not.toHaveBeenCalled();
  });

  it('tells the words of a phrase that has not ended yet', () => {
    const input = new WebSpeechInput({ SpeechRecognition: FakeRecognition });
    const unfinished: string[] = [];
    input.unfinished.subscribe((t) => unfinished.push(t));
    input.listen('uk-UA').subscribe();
    const [rec] = FakeRecognition.instances;
    expect(rec.interimResults).toBe(true);
    rec.say('сто', false);
    rec.say('стоп', false);
    rec.say('стоп');
    expect(unfinished).toEqual(['сто', 'стоп']);
  });

  it('starts anew when the phrase that has begun is to be forgotten, and only then', () => {
    const input = new WebSpeechInput({ SpeechRecognition: FakeRecognition });
    const heard: string[] = [];
    let error: unknown;
    input.forget();
    input.listen('uk-UA').subscribe({ next: (t) => heard.push(t), error: (e) => (error = e) });
    const [rec] = FakeRecognition.instances;
    input.forget();
    expect(rec.started).toBe(1);
    for (let i = 0; i < 5; i++) {
      rec.say('натисніть один', false);
      input.forget();
    }
    expect(rec.started).toBe(6);
    expect(error).toBeUndefined();
    rec.say('так');
    expect(heard).toEqual(['так']);
  });

  it('asks Android only for whole phrases: it cannot tell them from the unfinished ones', () => {
    const navigator = { userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/143' };
    const input = new WebSpeechInput({ SpeechRecognition: FakeRecognition, navigator });
    input.listen('uk-UA').subscribe();
    expect(FakeRecognition.instances[0].interimResults).toBe(false);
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

  it('asks for the microphone only to know the answer, and lets it go', async () => {
    const stop = vi.fn();
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] });
    const input = new WebSpeechInput({ navigator: { mediaDevices: { getUserMedia } } });
    expect(await input.requestAccess()).toBe('granted');
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(stop).toHaveBeenCalledTimes(1);

    getUserMedia.mockRejectedValue(new DOMException('', 'NotAllowedError'));
    expect(await input.requestAccess()).toBe('denied');
    getUserMedia.mockRejectedValue(new DOMException('', 'NotFoundError'));
    expect(await input.requestAccess()).toBe('missing');
    expect(await new WebSpeechInput({}).requestAccess()).toBe('missing');
  });

  it('knows the answer given before without asking again', async () => {
    const query = vi.fn().mockResolvedValue({ state: 'granted' });
    const input = new WebSpeechInput({ navigator: { permissions: { query } } });
    expect(await input.access()).toBe('granted');
    query.mockResolvedValue({ state: 'prompt' });
    expect(await input.access()).toBe('ask');
    query.mockRejectedValue(new TypeError('no such permission'));
    expect(await input.access()).toBe('ask');
    expect(await new WebSpeechInput({}).access()).toBe('ask');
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
    const spoken: { onstart?: () => void; onend?: () => void; onerror?: () => void }[] = [];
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
    // A page is kept silent until the first key press: nothing has started yet.
    expect(output.heard).toBe(false);
    void output.speak('три', 'uk-UA');
    spoken[2].onstart?.();
    expect(output.heard).toBe(true);
  });

  it('waits for the rest of a long phrase when one sentence of it has failed', async () => {
    const spoken: { onend?: () => void; onerror?: (e: { error: string }) => void }[] = [];
    const output = new WebSpeechOutput({
      speechSynthesis: { cancel: () => undefined, speak: (u: never) => spoken.push(u) },
      SpeechSynthesisUtterance: class {},
    });
    let ended = false;
    void output
      .speak(`${'а'.repeat(150)}. ${'б'.repeat(150)}.`, 'uk-UA')
      .then(() => (ended = true));
    spoken[0].onerror?.({ error: 'synthesis-failed' });
    await Promise.resolve();
    expect(ended).toBe(false);

    spoken[1].onend?.();
    await Promise.resolve();
    expect(ended).toBe(true);
  });

  it('gives a long text to the voice by whole sentences and waits for the last one', async () => {
    const spoken: { text: string; onend?: () => void }[] = [];
    class Utterance {
      constructor(public text: string) {}
    }
    const output = new WebSpeechOutput({
      speechSynthesis: { cancel: () => undefined, speak: (u: never) => spoken.push(u) },
      SpeechSynthesisUtterance: Utterance,
    });
    const text = `Швидкість 1.5.\n${'Слово за словом. '.repeat(30)}Кінець`;
    let ended = false;
    void output.speak(text, 'uk-UA').then(() => (ended = true));
    expect(spoken.length).toBeGreaterThan(2);
    expect(spoken.map((u) => u.text).join('')).toBe(text);
    expect(spoken.every((u) => u.text.length <= 200)).toBe(true);
    expect(spoken[0].text).toMatch(/^Швидкість 1\.5\.\nСлово за словом\./);
    spoken[0].onend?.();
    await Promise.resolve();
    expect(ended).toBe(false);
    spoken.at(-1)!.onend?.();
    await Promise.resolve();
    expect(ended).toBe(true);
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
