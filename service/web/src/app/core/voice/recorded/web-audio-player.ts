import { Clips } from './clips';
import { stretched } from './stretch';
import { ClipPlayer } from './recorded-speech';

const FOLDER = 'voice/uk';
/** A browser that allows sound starts it much sooner; one that does not never answers. */
const START_MS = 400;
/** Decoded sound is large: a second takes about 190 kB. */
const MOST_KEPT = 200;

type Fetch = (url: string) => Promise<Response>;

/** Adapter: recordings from the site itself, played with the Web Audio API. */
export class WebAudioPlayer implements ClipPlayer {
  private readonly create: (new () => AudioContext) | undefined;
  private readonly fetch: Fetch;
  speed = 1;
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

  wake(): void {
    void this.audio().resume();
  }

  load(clip: string): void {
    // The one who plays it finds out that it could not be loaded.
    this.sound(clip).catch(() => undefined);
  }

  async play(clip: string): Promise<'played' | 'blocked' | 'missing'> {
    const turn = ++this.turn;
    const context = this.audio();
    if (context.state !== 'running') {
      await Promise.race([context.resume(), new Promise((r) => setTimeout(r, START_MS))]);
      if ((context.state as AudioContextState) !== 'running') {
        return 'blocked';
      }
    }
    const buffer = await this.sound(clip).catch(() => null);
    if (buffer === null || turn !== this.turn) {
      return 'missing';
    }
    return new Promise((resolve) => {
      const source = context.createBufferSource();
      source.buffer = this.atSpeed(buffer, context);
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

  private atSpeed(buffer: AudioBuffer, context: AudioContext): AudioBuffer {
    if (this.speed === 1) {
      return buffer;
    }
    const sound = stretched(buffer.getChannelData(0), buffer.sampleRate, this.speed);
    const faster = context.createBuffer(1, sound.length, buffer.sampleRate);
    faster.copyToChannel(sound, 0);
    return faster;
  }

  private audio(): AudioContext {
    return (this.context ??= new this.create!());
  }

  private sound(clip: string): Promise<AudioBuffer> {
    const kept = this.sounds.get(clip);
    if (kept) {
      return kept;
    }
    const sound = this.decode(clip);
    this.sounds.set(clip, sound);
    sound.catch(() => this.sounds.delete(clip));
    if (this.sounds.size > MOST_KEPT) {
      this.sounds.delete(this.sounds.keys().next().value!);
    }
    return sound;
  }

  private async decode(clip: string): Promise<AudioBuffer> {
    const response = await this.fetch(`${FOLDER}/${clip}.mp3`);
    if (!response.ok) {
      throw new Error(`No recording ${clip}`);
    }
    return this.audio().decodeAudioData(await response.arrayBuffer());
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
