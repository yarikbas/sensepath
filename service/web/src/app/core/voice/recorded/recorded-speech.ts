import { SpeechOutput } from '../speech';
import { Clips, isLatin, stepsOf } from './clips';

/**
 * Port: plays recordings by their names. `blocked` means that the browser keeps the page silent
 * until the first key press, `missing` that there is no such recording to be had.
 */
export interface ClipPlayer {
  readonly supported: boolean;
  /** Will be needed soon. */
  load(clip: string): void;
  /** Resolves when the recording has ended or been stopped. */
  play(clip: string): Promise<'played' | 'blocked' | 'missing'>;
  stop(): void;
}

/** Recordings are in Ukrainian: the language browsers have no voice for. */
const LANGUAGE = /^uk\b/i;
/** Addresses and names of goods are written in Latin letters, and every browser can say them. */
const LATIN_VOICE = 'en-US';

/**
 * Reads Ukrainian from recordings made ahead (tools/voice), so that every browser speaks it with the
 * same good voice. A word without a recording is left to the voice of the browser and left out where
 * there is none: a name spelled letter by letter only confuses. Other languages are read by the
 * browser.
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
    const steps = stepsOf(text, clips);
    steps.forEach((step) => 'clip' in step && this.player.load(step.clip));
    for (const step of steps) {
      if ('pause' in step) {
        await new Promise((r) => setTimeout(r, step.pause));
      } else if ('text' in step) {
        const voice = isLatin(step.text) ? LATIN_VOICE : lang;
        if (await this.browser.hasVoice(voice)) {
          await this.browser.speak(step.text, voice);
        }
      } else {
        const result = await this.player.play(step.clip);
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
