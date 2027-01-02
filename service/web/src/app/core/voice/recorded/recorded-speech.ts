import { SpeechOutput, VoiceCue } from '../speech';
import { Clips, Step, Whole, Words, isLatin, liveStepsOf, stepsOf } from './clips';

/** A sound that is made for these words now. Fails when it cannot be had. */
export type LiveSound = () => Promise<ArrayBuffer>;

type Played = 'played' | 'blocked' | 'missing';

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
  /** Resolves when all these recordings can be played at once, or with false when one cannot be had. */
  ready(clips: readonly string[], live?: LiveSound): Promise<boolean>;
  /** Resolves when the recording has ended or been stopped. */
  play(clip: string, live?: LiveSound): Promise<Played>;
  cue?(kind: VoiceCue): void;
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
/** After so long the recordings of a sentence with a number are given up. */
const PATIENCE_MS = 5_000;
/** A name has nothing to take its place, so it is waited for as long as the server may take. */
const NAME_PATIENCE_MS = 6_000;
/** A sentence can be put together from recordings, and that is better than a long silence. */
const SENTENCE_PATIENCE_MS = 2_000;
/** Between two phrases that follow each other. */
const BETWEEN_PHRASES_MS = 400;
/** What begins sooner after the end of a phrase goes on from it. */
const FOLLOWS_MS = 50;
/** Until then the microphone may still hand over our own last words. */
const WAITING_AFTER_MS = 700;

/**
 * Reads Ukrainian from recordings made ahead (tools/voice), so that every browser speaks it with the
 * same good voice. Words without a recording, such as the names people give, are said by the live
 * voice; without it they are left to the voice of the browser and left out where there is none: a name
 * spelled letter by letter only confuses. A sentence with a number is never read in part: another voice
 * says all of it, or the person is told that it was not said. Other languages are read by the browser.
 */
export class RecordedSpeech implements SpeechOutput {
  private clips: Promise<Clips> | null = null;
  private hasPlayed = false;
  /** Ends the phrase that is being read now. */
  private end: (() => void) | null = null;
  /** Once in a phrase is enough. */
  private hasApologised = false;
  private endedAt = -Infinity;
  /** Something of this phrase was heard. */
  private hasSounded = false;
  /** Since when a phrase has been waiting for its next sound. */
  private silentSince: number | null = null;

  constructor(
    private readonly browser: SpeechOutput,
    private readonly player: ClipPlayer,
    private readonly loadClips: () => Promise<Clips>,
    private readonly live: LiveVoice = { say: async () => null },
    /** Said in place of a sentence with a number that nobody can say. */
    private readonly unsaid: () => string = () => '',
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

  isWaiting(): boolean {
    return this.silentSince !== null && Date.now() - this.silentSince >= WAITING_AFTER_MS;
  }

  async prepare(text: string, lang: string): Promise<void> {
    const clips = this.player.supported ? await this.recordings(lang) : null;
    if (clips) {
      const steps = liveStepsOf(text, clips);
      this.load(steps);
      this.prepareWords(steps);
    }
  }

  async hasVoice(lang: string): Promise<boolean> {
    return (await this.recordings(lang)) !== null || this.browser.hasVoice(lang);
  }

  cancel(): void {
    this.stopPlayback();
    this.browser.cancel();
  }

  cue(kind: VoiceCue): void {
    this.player.cue?.(kind);
  }

  speak(text: string, lang: string): Promise<void> {
    this.stopPlayback();
    if (!this.player.supported || !LANGUAGE.test(lang)) {
      return this.browser.speak(text, lang);
    }
    this.browser.cancel();
    return new Promise((resolve) => {
      const end = () => {
        if (this.end === end) {
          this.end = null;
          this.silentSince = null;
          this.player.stop();
          resolve();
        }
      };
      const finish = () => {
        if (this.end === end && this.hasSounded) this.endedAt = Date.now();
        end();
      };
      const follows = Date.now() - this.endedAt < FOLLOWS_MS;
      this.end = end;
      this.hasSounded = false;
      void this.read(text, lang, () => this.end === end, follows).then(finish, finish);
    });
  }

  private stopPlayback(): void {
    if (this.end) this.end();
    else this.player.stop();
  }

  private async read(
    text: string,
    lang: string,
    goesOn: () => boolean,
    follows: boolean,
  ): Promise<void> {
    const clips = await this.recordings(lang);
    if (!goesOn()) {
      return;
    }
    if (clips === null) {
      return this.browser.speak(text, lang);
    }
    this.hasApologised = false;
    // Without the network it is too late to ask for it.
    this.load(this.apology(clips));
    const steps = liveStepsOf(text, clips);
    if (follows) {
      this.load(steps);
      this.prepareWords(steps);
      await pause(BETWEEN_PHRASES_MS);
      if (!goesOn()) return;
    }
    await this.readSteps(steps, lang, goesOn);
  }

  private apology(clips: Clips): Step[] {
    return stepsOf(this.unsaid(), clips);
  }

  private load(steps: readonly Step[]): void {
    clipsOf(steps).forEach((clip) => this.player.load(clip));
  }

  /** Says only whether the browser keeps the page silent: what has played is remembered here. */
  private async readSteps(
    steps: readonly Step[],
    lang: string,
    goesOn: () => boolean,
  ): Promise<'blocked' | 'missing'> {
    this.load(steps);
    for (const [i, step] of steps.entries()) {
      this.prepareWords(steps.slice(i));
      if ('pause' in step) {
        await pause(step.pause);
      } else {
        const result =
          'clip' in step
            ? await this.player.play(step.clip)
            : 'whole' in step
              ? await this.readWhole(step, lang, goesOn)
              : await this.readWords(step, lang, goesOn);
        this.hasPlayed ||= result === 'played';
        this.hasSounded ||= result === 'played';
        if (result === 'blocked') {
          return result;
        }
      }
      if (!goesOn()) {
        break;
      }
    }
    return 'missing';
  }

  /** Not all at once: the server says one after another, and the person may stop listening. */
  private prepareWords(steps: readonly Step[]): void {
    steps
      .flatMap((step) => ('whole' in step ? step.steps : [step]))
      .flatMap((step) => ('text' in step && !isLatin(step.text) ? [step.text] : []))
      .slice(0, AHEAD)
      .forEach((text) => this.player.load(LIVE + text, this.soundOf(text)));
  }

  /** Words nobody has recorded: Latin ones by the English voice, the rest by the live one, if they can. */
  private async readWords(
    { text, otherwise }: Words,
    lang: string,
    goesOn: () => boolean,
  ): Promise<Played> {
    const voice = isLatin(text) ? LATIN_VOICE : lang;
    const useEnglish = voice === LATIN_VOICE && (await this.browser.hasVoice(voice));
    if (!goesOn()) return 'missing';
    if (!useEnglish) {
      const patience = otherwise ? SENTENCE_PATIENCE_MS : NAME_PATIENCE_MS;
      const result = await this.playLive(text, patience, goesOn);
      if (result !== 'missing' || !goesOn()) {
        return result;
      }
    }
    // Check the complete set of recordings for a number before trying another voice.
    if (otherwise?.some((step) => 'whole' in step)) {
      return this.readSteps(otherwise, lang, goesOn);
    }
    // Let the browser say the entire sentence before falling back to single-word recordings.
    const canSpeak = useEnglish || (await this.browser.hasVoice(voice));
    if (!goesOn()) return 'missing';
    if (canSpeak) {
      await this.browser.speak(text, voice);
    } else if (otherwise) {
      return this.readSteps(otherwise, lang, goesOn);
    }
    return 'missing';
  }

  private async readWhole(
    { whole, steps }: Whole,
    lang: string,
    goesOn: () => boolean,
  ): Promise<Played> {
    const isReady = await this.within(PATIENCE_MS, this.player.ready(clipsOf(steps)));
    if (!goesOn()) {
      return 'missing';
    }
    if (isReady) {
      return this.readSteps(steps, lang, goesOn);
    }
    const result = await this.playLive(whole, NAME_PATIENCE_MS, goesOn);
    if (result !== 'missing' || !goesOn()) {
      return result;
    }
    const canSpeak = await this.browser.hasVoice(lang);
    if (!goesOn()) return 'missing';
    if (canSpeak) {
      await this.browser.speak(whole, lang);
      return 'missing';
    }
    const clips = this.hasApologised ? null : await this.recordings(lang);
    if (clips === null || !goesOn()) {
      return 'missing';
    }
    this.hasApologised = true;
    return this.readSteps(this.apology(clips), lang, goesOn);
  }

  private async playLive(text: string, patience: number, goesOn: () => boolean): Promise<Played> {
    const sound = this.soundOf(text);
    const isReady = await this.within(patience, this.player.ready([LIVE + text], sound));
    return isReady && goesOn() ? this.player.play(LIVE + text, sound) : 'missing';
  }

  /** False when it takes too long. Meanwhile nothing sounds, though the phrase goes on. */
  private async within(ms: number, ready: Promise<boolean>): Promise<boolean> {
    const since = (this.silentSince = Date.now());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<false>((r) => (timer = setTimeout(() => r(false), ms)));
    try {
      return await Promise.race([ready, late]);
    } finally {
      clearTimeout(timer);
      // Another phrase may be waiting already.
      if (this.silentSince === since) this.silentSince = null;
    }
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

function pause(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function clipsOf(steps: readonly Step[]): string[] {
  return steps.flatMap((step) =>
    'whole' in step ? clipsOf(step.steps) : 'clip' in step ? [step.clip] : [],
  );
}
