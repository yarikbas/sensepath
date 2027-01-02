import { DestroyRef, Signal, effect, inject, signal, untracked } from '@angular/core';
import { VoiceControlService } from '../voice/voice-control.service';
import type { TextField } from './fields';
import { SOUND_RECORDER } from './sound-recorder';

/** The support service takes no more. */
const MAX_BYTES = 2 * 1024 * 1024;

/**
 * The voice behind a dictated text: recorded only while the person dictates into this field, and
 * sent only together with the message. Make it in a page, like a form control.
 */
export class SpokenNote {
  private readonly recorder = inject(SOUND_RECORDER);
  private readonly has = signal(false);

  /** Something was dictated, and its sound can go with the text. */
  readonly recorded = this.has.asReadonly();
  /** The person may leave the sound out. */
  readonly keep = signal(true);

  constructor(field: Signal<TextField | undefined>) {
    const voice = inject(VoiceControlService);
    effect(() => {
      const now = field();
      const isDictating = now !== undefined && voice.dictating() === now;
      untracked(() => (isDictating ? this.begin() : this.recorder.pause()));
    });
    inject(DestroyRef).onDestroy(() => void this.drop());
  }

  /** The sound to send, if there is one and the person has left it in. */
  async take(): Promise<Blob | 'tooLong' | null> {
    const isWanted = this.keep();
    const sound = await this.finish();
    if (!isWanted || sound === null) {
      return null;
    }
    return sound.size <= MAX_BYTES ? sound : 'tooLong';
  }

  /** The text was thrown away, and the sound goes with it. */
  async drop(): Promise<void> {
    await this.finish();
  }

  private begin(): void {
    if (this.recorder.supported) {
      this.has.set(true);
      void this.recorder.record();
    }
  }

  private finish(): Promise<Blob | null> {
    this.has.set(false);
    this.keep.set(true);
    return this.recorder.finish();
  }
}
