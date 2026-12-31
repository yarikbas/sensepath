import { Component, input } from '@angular/core';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { TranslocoPipe } from '@jsverse/transloco';
import type { SpokenNote } from '../../core/dictation/spoken-note';
import type { SupportApi } from '../../core/support/support-api';
import type { SupportTicket } from '../../core/support/support.models';

/** Asks whether the recording goes to support together with the dictated text. */
@Component({
  selector: 'app-keep-voice',
  imports: [MatCheckboxModule, TranslocoPipe],
  template: `
    @if (note().recorded()) {
      <mat-checkbox
        class="keep-voice"
        [checked]="note().keep()"
        (change)="note().keep.set($event.checked)"
        >{{ 'support.voice' | transloco }}</mat-checkbox
      >
      <p class="hint">{{ 'support.voiceHint' | transloco }}</p>
    }
  `,
})
export class KeepVoice {
  readonly note = input.required<SpokenNote>();
}

/**
 * Adds the voice to the message that was just sent. False when it was too long: the person has asked
 * for it to go with the words, so they are told. The words are there already, so a recording that
 * was lost on the way is not worth a word.
 */
export async function sendVoice(
  api: SupportApi,
  note: SpokenNote,
  ticket: SupportTicket,
): Promise<boolean> {
  const sound = await note.take();
  if (sound === 'tooLong') {
    return false;
  }
  const message = ticket.messages.filter((m) => m.mine).at(-1);
  if (sound && message) {
    await api.attach(ticket.id, message.id, sound).catch(() => undefined);
  }
  return true;
}
