import { WebAudioPlayer, loadClips } from './web-audio-player';

class FakeSource {
  buffer: unknown = null;
  onended: (() => void) | null = null;
  started = false;
  connect() {
    return undefined;
  }
  start() {
    this.started = true;
  }
  stop() {
    this.onended?.();
  }
}

class FakeContext {
  static last: FakeContext;
  static allowed = true;
  state = 'suspended';
  destination = {};
  sources: FakeSource[] = [];
  constructor() {
    FakeContext.last = this;
  }
  resume(): Promise<void> {
    if (!FakeContext.allowed) {
      // Browsers leave the promise open until the person does something.
      return new Promise(() => undefined);
    }
    this.state = 'running';
    return Promise.resolve();
  }
  async decodeAudioData(data: ArrayBuffer) {
    return { decoded: data.byteLength };
  }
  createBufferSource() {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }
}

describe('WebAudioPlayer', () => {
  let fetched: string[];
  let ok: boolean;
  let player: WebAudioPlayer;

  beforeEach(() => {
    fetched = [];
    ok = true;
    FakeContext.allowed = true;
    player = new WebAudioPlayer({
      AudioContext: FakeContext,
      fetch: async (url: string) => {
        fetched.push(url);
        return { ok, arrayBuffer: async () => new ArrayBuffer(8) };
      },
    });
  });

  const started = () =>
    vi.waitFor(() => {
      const source = FakeContext.last.sources.at(-1);
      expect(source?.started).toBe(true);
      return source!;
    });

  it('plays a recording to its end and loads it once', async () => {
    player.load('abc');
    const playing = player.play('abc');
    const source = await started();
    expect(source.buffer).toEqual({ decoded: 8 });
    source.onended?.();
    expect(await playing).toBe('played');
    expect(fetched).toEqual(['voice/uk/abc.mp3']);
  });

  it('plays a sound made for it now, once made', async () => {
    const make = vi.fn(async () => new ArrayBuffer(3));
    player.load('=Аня', make);
    const playing = player.play('=Аня', make);
    const source = await started();
    expect(source.buffer).toEqual({ decoded: 3 });
    source.onended?.();
    expect(await playing).toBe('played');
    expect(make).toHaveBeenCalledTimes(1);
    expect(fetched).toEqual([]);
  });

  it('says when there is no such sound', async () => {
    const refuse = () => Promise.reject(new Error('busy'));
    player.load('=Аня', refuse);
    expect(await player.play('=Аня', refuse)).toBe('missing');
  });

  it('ends at once when it is stopped', async () => {
    const playing = player.play('abc');
    await started();
    player.stop();
    expect(await playing).toBe('played');
    player.stop();
  });

  it('can still stop the next recording when the end of the one before comes late', async () => {
    void player.play('abc');
    const first = await started();
    void player.play('def');
    await vi.waitFor(() => expect(FakeContext.last.sources).toHaveLength(2));
    const second = await started();
    const stop = vi.spyOn(second, 'stop');
    first.onended?.();
    player.stop();
    expect(stop).toHaveBeenCalled();
  });

  it('sounds a signal asked for right after the voice was stopped', async () => {
    void player.play('abc');
    const source = await started();
    // A browser tells that a sound has ended only a moment after it was stopped.
    source.stop = () => undefined;
    const tones: unknown[] = [];
    const ramp = {
      setValueAtTime() {},
      linearRampToValueAtTime() {},
      exponentialRampToValueAtTime() {},
    };
    Object.assign(FakeContext.last, {
      currentTime: 0,
      createOscillator: () => {
        const tone = { frequency: ramp, connect: (node: object) => node, start() {}, stop() {} };
        tones.push(tone);
        return tone;
      },
      createGain: () => ({ gain: ramp, connect: () => undefined }),
    });

    player.stop();
    player.cue('ready');

    expect(tones).toHaveLength(1);
  });

  it('does not start a recording that was stopped while it was loading', async () => {
    const playing = player.play('abc');
    player.stop();
    expect(await playing).toBe('missing');
    expect(FakeContext.last.sources).toEqual([]);
  });

  it('tells when the browser keeps the page silent', async () => {
    FakeContext.allowed = false;
    expect(await player.play('abc')).toBe('blocked');
  });

  it('tells when there is no recording, and asks for it again next time', async () => {
    ok = false;
    expect(await player.play('abc')).toBe('missing');
    ok = true;
    const playing = player.play('abc');
    (await started()).onended?.();
    expect(await playing).toBe('played');
  });

  it('knows whether all recordings can be had, and has them then', async () => {
    expect(await player.ready(['abc', 'def'])).toBe(true);
    void player.play('def');
    await started();
    expect(fetched).toEqual(['voice/uk/abc.mp3', 'voice/uk/def.mp3']);
    ok = false;
    expect(await player.ready(['abc', 'ghi'])).toBe(false);
  });

  it('does not keep every recording it has played', async () => {
    for (let i = 0; i < 300; i++) {
      player.load(`clip${i}`);
    }
    player.load('clip299');
    player.load('clip0');
    expect(fetched).toHaveLength(301);
  });

  it('is not supported by a browser without Web Audio', () => {
    expect(new WebAudioPlayer({}).supported).toBe(false);
    expect(player.supported).toBe(true);
  });
});

describe('loadClips', () => {
  it('reads the list of recordings', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ кнопка: 'abc' }) }));
    expect([...(await loadClips({ fetch }))]).toEqual([['кнопка', 'abc']]);
    expect(fetch).toHaveBeenCalledWith('voice/uk/clips.json');
  });

  it('fails when there is none', async () => {
    await expect(loadClips({ fetch: async () => ({ ok: false }) })).rejects.toThrow();
  });
});
