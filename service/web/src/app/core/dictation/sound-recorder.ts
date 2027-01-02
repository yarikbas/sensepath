import { InjectionToken } from '@angular/core';

/** Port: keeps the sound of what a person says, in one piece also when they stop and go on. */
export interface SoundRecorder {
  readonly supported: boolean;
  /** Starts, or goes on after {@link pause}. Without a microphone nothing is recorded. */
  record(): Promise<void>;
  pause(): void;
  /** Gives the microphone back and returns the sound; null when there is none. */
  finish(): Promise<Blob | null>;
}

export const SOUND_RECORDER = new InjectionToken<SoundRecorder>('SOUND_RECORDER', {
  providedIn: 'root',
  factory: () => new WebSoundRecorder(),
});

/** The formats the support service takes, the smallest first. */
const FORMATS = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];
/** Enough for speech: about ten minutes in 2 MB. */
const BITS_PER_SECOND = 24_000;

/** There only one program at a time gets the microphone, and recognising the words matters more. */
const PHONE = /Android|iPhone|iPad/;

interface Browser {
  MediaRecorder?: typeof MediaRecorder;
  navigator?: { userAgent?: string; mediaDevices?: Pick<MediaDevices, 'getUserMedia'> };
}

/** Adapter: MediaRecorder of the browser. */
export class WebSoundRecorder implements SoundRecorder {
  readonly supported: boolean;
  private readonly format: string | undefined;
  private recorder: MediaRecorder | null = null;
  private pieces: Blob[] = [];
  /** The person may have finished before the browser has given the microphone. */
  private isWanted = false;

  constructor(private readonly browser: Browser = globalThis as Browser) {
    const { MediaRecorder: Recorder, navigator } = browser;
    this.format = FORMATS.find((f) => Recorder?.isTypeSupported(f));
    this.supported =
      !!navigator?.mediaDevices && !!this.format && !PHONE.test(navigator.userAgent ?? '');
  }

  async record(): Promise<void> {
    if (!this.supported) {
      return;
    }
    this.isWanted = true;
    if (this.recorder) {
      // It has stopped by itself when the microphone is gone; what it has is kept for the end.
      if (this.recorder.state !== 'inactive') this.recorder.resume();
      return;
    }
    let stream: MediaStream;
    try {
      stream = await this.browser.navigator!.mediaDevices!.getUserMedia({ audio: true });
    } catch {
      // The words are written down anyway; the sound is an addition to them.
      return;
    }
    if (!this.isWanted || this.recorder) {
      release(stream);
      return;
    }
    this.pieces = [];
    this.recorder = new this.browser.MediaRecorder!(stream, {
      mimeType: this.format,
      audioBitsPerSecond: BITS_PER_SECOND,
    });
    this.recorder.addEventListener('dataavailable', (e) => this.pieces.push(e.data));
    this.recorder.start();
  }

  pause(): void {
    this.isWanted = false;
    if (this.recorder?.state === 'recording') {
      this.recorder.pause();
    }
  }

  async finish(): Promise<Blob | null> {
    this.isWanted = false;
    const { recorder } = this;
    if (!recorder) {
      return null;
    }
    this.recorder = null;
    // A recorder that has stopped by itself never says so again.
    if (recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        recorder.addEventListener('stop', () => resolve(), { once: true });
        recorder.stop();
      });
    }
    release(recorder.stream);
    const sound = new Blob(this.pieces, { type: this.format!.split(';')[0] });
    this.pieces = [];
    return sound.size > 0 ? sound : null;
  }
}

const release = (stream: MediaStream) => stream.getTracks().forEach((track) => track.stop());
