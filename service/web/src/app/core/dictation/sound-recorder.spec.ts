import { WebSoundRecorder } from './sound-recorder';

describe('WebSoundRecorder', () => {
  const stopTrack = vi.fn();
  const getUserMedia = vi.fn();
  let log: string[];
  let made: { type: string; bits: number }[];

  class Recorder extends EventTarget {
    static isTypeSupported = (type: string) => type.startsWith('audio/ogg');
    state = 'inactive';
    constructor(
      readonly stream: MediaStream,
      options: MediaRecorderOptions,
    ) {
      super();
      made.push({ type: options.mimeType!, bits: options.audioBitsPerSecond! });
    }
    start = () => this.turn('recording', 'start');
    pause = () => this.turn('paused', 'pause');
    resume = () => this.turn('recording', 'resume');
    stop = () => {
      this.turn('inactive', 'stop');
      this.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob(['sound']) }));
      this.dispatchEvent(new Event('stop'));
    };
    private turn(state: string, what: string) {
      this.state = state;
      log.push(what);
    }
  }

  const create = (Kind: unknown = Recorder) =>
    new WebSoundRecorder({
      MediaRecorder: Kind as typeof MediaRecorder,
      navigator: { mediaDevices: { getUserMedia } },
    });

  beforeEach(() => {
    [log, made] = [[], []];
    stopTrack.mockReset();
    getUserMedia.mockReset().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] });
  });

  it('keeps one sound of all that was said and gives the microphone back', async () => {
    const recorder = create();
    expect(recorder.supported).toBe(true);
    await recorder.record();
    recorder.pause();
    recorder.pause();
    await recorder.record();
    const sound = await recorder.finish();
    expect(log).toEqual(['start', 'pause', 'resume', 'stop']);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(made).toEqual([{ type: 'audio/ogg;codecs=opus', bits: 24_000 }]);
    expect(sound?.type).toBe('audio/ogg');
    expect(await sound?.text()).toBe('sound');
    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(await recorder.finish()).toBeNull();
  });

  it('keeps what was said when the microphone is unplugged in the middle', async () => {
    let plugged: Recorder | undefined;
    class Unplugged extends Recorder {
      constructor(stream: MediaStream, options: MediaRecorderOptions) {
        super(stream, options);
        plugged = this;
      }
    }
    const recorder = create(Unplugged);
    await recorder.record();
    // A browser stops the recorder itself when its microphone is gone, and tells about it once.
    plugged!.stop();
    plugged!.stop = () => undefined;

    await expect(recorder.record()).resolves.toBeUndefined();
    expect(await (await recorder.finish())?.text()).toBe('sound');
    expect(stopTrack).toHaveBeenCalledTimes(1);
  });

  it('gives the microphone back when the person has finished before it was opened', async () => {
    const recorder = create();
    const opening = recorder.record();
    recorder.pause();
    await opening;
    expect(log).toEqual([]);
    expect(stopTrack).toHaveBeenCalledTimes(1);
  });

  it('records nothing without a microphone or in a browser that cannot', async () => {
    getUserMedia.mockRejectedValue(new DOMException('', 'NotAllowedError'));
    const recorder = create();
    await recorder.record();
    expect(await recorder.finish()).toBeNull();

    const old = create(
      class extends Recorder {
        static override isTypeSupported = () => false;
      },
    );
    expect(old.supported).toBe(false);
    expect(new WebSoundRecorder({}).supported).toBe(false);
    const phone = new WebSoundRecorder({
      MediaRecorder: Recorder as unknown as typeof MediaRecorder,
      navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 15)', mediaDevices: { getUserMedia } },
    });
    expect(phone.supported).toBe(false);
    await old.record();
    expect(await old.finish()).toBeNull();
  });
});
