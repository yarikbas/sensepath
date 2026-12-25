import { SpeechOutput } from '../speech';
import { Clips, Step, isLatin, liveStepsOf } from './clips';

/** A sound that is made for these words now. Fails when it cannot be had. */
export type LiveSound = () => Promise<ArrayBuffer>;

/** Port: says any Ukrainian words with the voice of the recordings. */
export interface LiveVoice {
  /** Null when nobody can say them now. */
  say(text: string): Promise<ArrayBuffer | null>;
}

/**
 * Port: plays recordings by their names. `blocked` means that the browser keeps the page silent
 * until the first key press, `missing` that there is no such recording to be had.
 */
export interface ClipPlayer {
  readonly supported: boolean;
  /** Will be needed soon. */
  load(clip: string, live?: LiveSound): void;
  /** Resolves when the recording has ended or been stopped. */
  play(clip: string, live?: LiveSound): Promise<'played' | 'blocked' | 'missing'>;
  stop(): void;
}

/** Recordings are in Ukrainian: the language browsers have no voice for. */
const LANGUAGE = /^uk\b/i;
/** Addresses and names of goods are written in Latin letters, and every browser can say them. */
const LATIN_VOICE = 'en-US';

/** A name of a recording never looks like this. */
const LIVE = '=';
/** So many live sounds are asked for before they are needed. */
const AHEAD = 2;

/**
 * Reads Ukrainian from recordings made ahead (tools/voice), so that every browser speaks it with the
 * same good voice. Words without a recording, such as the names people give, are said by the live
 * voice; without it they are left to the voice of the browser and left out where there is none: a name
 * spelled letter by letter only confuses. Other languages are read by the browser.
 */
export class RecordedSpeech implements SpeechOutput {
  private clips: Promise<Clips> | null = null;
  private hasPlayed = false;
  /** Ends the phrase that is being read now. */
  private end: (() => void) | null = null;

  constructor(
    private readonly browser: SpeechOutput,
    private readonly player: ClipPlayer,
    private readonly loadClips: () => Promise<Clips>,
    private readonly live: LiveVoice = { say: async () => null },
  ) {}

  get supported(): boolean {
    return this.player.supported || this.browser.supported;
  }

  get heard(): boolean {
    return this.hasPlayed || this.browser.heard;
  }

  isSpeaking(): boolean {
    return this.end !== null || this.browser.isSpeaking();
  }

  async hasVoice(lang: string): Promise<boolean> {
    return (await this.recordings(lang)) !== null || this.browser.hasVoice(lang);
  }

  cancel(): void {
    this.end?.();
    this.browser.cancel();
  }

  speak(text: string, lang: string): Promise<void> {
    this.end?.();
    if (!this.player.supported || !LANGUAGE.test(lang)) {
      return this.browser.speak(text, lang);
    }
    this.browser.cancel();
    return new Promise((resolve) => {
      const end = () => {
        if (this.end === end) {
          this.end = null;
          this.player.stop();
          resolve();
        }
      };
      this.end = end;
      void this.read(text, lang, () => this.end === end).then(end, end);
    });
  }

  private async read(text: string, lang: string, goesOn: () => boolean): Promise<void> {
    const clips = await this.recordings(lang);
    if (!goesOn()) {
      return;
    }
    if (clips === null) {
      return this.browser.speak(text, lang);
    }
    await this.readSteps(liveStepsOf(text, clips), lang, goesOn);
  }

  private async readSteps(
    steps: readonly Step[],
    lang: string,
    goesOn: () => boolean,
  ): Promise<void> {
    steps.forEach((step) => 'clip' in step && this.player.load(step.clip));
    for (const [i, step] of steps.entries()) {
      this.prepareWords(steps.slice(i));
      if ('pause' in step) {
        await new Promise((r) => setTimeout(r, step.pause));
      } else {
        const result =
          'clip' in step
            ? await this.player.play(step.clip)
            : await this.readWords(step, lang, goesOn);
        this.hasPlayed ||= result === 'played';
        if (result === 'blocked') {
          return;
        }
      }
      if (!goesOn()) {
        return;
      }
    }
  }

  /** Not all at once: the server says one after another, and the person may stop listening. */
  private prepareWords(steps: readonly Step[]): void {
    steps
      .flatMap((step) => ('text' in step && !isLatin(step.text) ? [step.text] : []))
      .slice(0, AHEAD)
      .forEach((text) => this.player.load(LIVE + text, this.soundOf(text)));
  }

  /** Words nobody has recorded: Latin ones by the English voice, the rest by the live one, if they can. */
  private async readWords(
    { text, otherwise }: { text: string; otherwise?: readonly Step[] },
    lang: string,
    goesOn: () => boolean,
  ): Promise<'played' | 'blocked' | 'missing'> {
    const voice = isLatin(text) ? LATIN_VOICE : lang;
    if (voice !== LATIN_VOICE || !(await this.browser.hasVoice(voice))) {
      const result = await this.player.play(LIVE + text, this.soundOf(text));
      if (result !== 'missing' || !goesOn()) {
        return result;
      }
    }
    if (otherwise) {
      await this.readSteps(otherwise, lang, goesOn);
    } else if (await this.browser.hasVoice(voice)) {
      await this.browser.speak(text, voice);
    }
    return 'missing';
  }

  private soundOf(text: string): LiveSound {
    return async () => {
      const sound = await this.live.say(text);
      if (sound === null) {
        throw new Error('Nobody can say it now');
      }
      return sound;
    };
  }

  private async recordings(lang: string): Promise<Clips | null> {
    if (!this.player.supported || !LANGUAGE.test(lang)) {
      return null;
    }
    try {
      return await (this.clips ??= this.loadClips());
    } catch {
      // No network now; the next phrase tries again.
      this.clips = null;
      return null;
    }
  }
}
