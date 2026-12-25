import { Clips } from './clips';
import { ClipPlayer, LiveSound } from './recorded-speech';

const FOLDER = 'voice/uk';
/** A browser that allows sound starts it much sooner; one that does not never answers. */
const START_MS = 400;
/** Decoded sound is large: a second takes about 190 kB. */
const MOST_KEPT = 200;

type Fetch = (url: string) => Promise<Response>;

/** Adapter: recordings from the site itself and sounds made now, played with the Web Audio API. */
export class WebAudioPlayer implements ClipPlayer {
  private readonly create: (new () => AudioContext) | undefined;
  private readonly fetch: Fetch;
  private context: AudioContext | null = null;
  private readonly sounds = new Map<string, Promise<AudioBuffer>>();
  private source: AudioBufferSourceNode | null = null;
  private turn = 0;

  constructor(win: object) {
    const w = win as { AudioContext?: new () => AudioContext; fetch?: Fetch };
    this.create = w.AudioContext;
    this.fetch = (url) => w.fetch!(url);
  }

  get supported(): boolean {
    return this.create !== undefined;
  }

  load(clip: string, live?: LiveSound): void {
    // The one who plays it finds out that it could not be loaded.
    this.sound(clip, live).catch(() => undefined);
  }

  ready(clips: readonly string[]): Promise<boolean> {
    return Promise.all(clips.map((clip) => this.sound(clip))).then(
      () => true,
      () => false,
    );
  }

  async play(clip: string, live?: LiveSound): Promise<'played' | 'blocked' | 'missing'> {
    const turn = ++this.turn;
    const context = this.audio();
    if (context.state !== 'running') {
      await Promise.race([context.resume(), new Promise((r) => setTimeout(r, START_MS))]);
      if ((context.state as AudioContextState) !== 'running') {
        return 'blocked';
      }
    }
    const buffer = await this.sound(clip, live).catch(() => null);
    if (buffer === null || turn !== this.turn) {
      return 'missing';
    }
    return new Promise((resolve) => {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      source.onended = () => {
        if (this.source === source) {
          this.source = null;
        }
        resolve('played');
      };
      this.source = source;
      source.start();
    });
  }

  stop(): void {
    this.turn++;
    this.source?.stop();
  }

  private audio(): AudioContext {
    return (this.context ??= new this.create!());
  }

  private sound(clip: string, live?: LiveSound): Promise<AudioBuffer> {
    const kept = this.sounds.get(clip);
    if (kept) {
      return kept;
    }
    const sound = this.decode(live ?? (() => this.recording(clip)));
    this.sounds.set(clip, sound);
    sound.catch(() => this.sounds.delete(clip));
    if (this.sounds.size > MOST_KEPT) {
      this.sounds.delete(this.sounds.keys().next().value!);
    }
    return sound;
  }

  private async decode(sound: LiveSound): Promise<AudioBuffer> {
    return this.audio().decodeAudioData(await sound());
  }

  private async recording(clip: string): Promise<ArrayBuffer> {
    const response = await this.fetch(`${FOLDER}/${clip}.mp3`);
    if (!response.ok) {
      throw new Error(`No recording ${clip}`);
    }
    return response.arrayBuffer();
  }
}

/** The list of recordings, made together with them by tools/voice/record.py. */
export async function loadClips(win: object): Promise<Clips> {
  const response = await (win as { fetch: Fetch }).fetch(`${FOLDER}/clips.json`);
  if (!response.ok) {
    throw new Error('No list of recordings');
  }
  return new Map(Object.entries((await response.json()) as Record<string, string>));
}
