import { SpeechOutput } from '../speech';
import { Clips, spelled, stepsOf } from './clips';

/**
 * Port: plays recordings by their names. `blocked` means that the browser keeps the page silent
 * until the first key press, `missing` that there is no such recording to be had.
 */
export interface ClipPlayer {
  readonly supported: boolean;
  /** 1 is the speed of the recordings. */
  speed: number;
  /** Lets the page speak from now on, if called while a key press or a touch is handled. */
  wake(): void;
  /** Will be needed soon. */
  load(clip: string): void;
  /** Resolves when the recording has ended or been stopped. */
  play(clip: string): Promise<'played' | 'blocked' | 'missing'>;
  stop(): void;
}

/** Recordings are in Ukrainian: the language browsers have no voice for. */
const LANGUAGE = /^uk\b/i;

/**
 * Reads Ukrainian from recordings made ahead (tools/voice), so that every browser speaks it with the
 * same good voice. A word without a recording, such as a name, is left to the voice of the browser
 * and spelled out where there is none. Other languages are read by the browser.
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

  get speed(): number {
    return this.player.speed;
  }

  set speed(speed: number) {
    this.player.speed = speed;
    this.browser.speed = speed;
  }

  wake(): void {
    if (this.player.supported) {
      this.player.wake();
    }
    this.browser.wake();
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
    let steps = stepsOf(text, clips);
    if (steps.some((step) => 'text' in step) && !(await this.browser.hasVoice(lang))) {
      steps = steps.flatMap((step) =>
        'text' in step ? spelled(step.text, clips).map((clip) => ({ clip })) : [step],
      );
    }
    if (!goesOn()) {
      return;
    }
    steps.forEach((step) => 'clip' in step && this.player.load(step.clip));
    for (const step of steps) {
      if ('pause' in step) {
        await new Promise((r) => setTimeout(r, step.pause));
      } else if ('text' in step) {
        await this.browser.speak(step.text, lang);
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
