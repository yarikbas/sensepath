import { Component, afterNextRender, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { squeeze } from '../narrator/narrator';
import { VoiceControlService } from '../voice/voice-control.service';
import type { TextField } from './fields';

/**
 * The microphone next to a text field. Put it right after the field and name the field in `for`.
 * Tab passes it by, or every field would take two presses; from the field itself it is Alt+G.
 */
@Component({
  selector: 'app-dictate',
  imports: [MatButtonModule, MatIconModule, TranslocoPipe],
  template: `
    @if (voice.supported) {
      <button
        mat-icon-button
        type="button"
        tabindex="-1"
        [class.on]="on()"
        [attr.aria-pressed]="on()"
        [attr.aria-label]="'dictation.button' | transloco: { name: name() }"
        aria-keyshortcuts="Alt+G"
        (click)="voice.dictate(for())"
      >
        <mat-icon aria-hidden="true">
          <svg viewBox="0 -960 960 960">
            <path
              d="M408-454q-29-31-29-75v-251q0-42 29.5-71t71.5-29q42 0 71.5 29t29.5 71v251q0 44-29 75t-72 31q-43 0-72-31Zm42 334v-136q-106-11-178-89t-72-184h60q0 91 64.5 153T480-314q91 0 155.5-62T700-529h60q0 106-72 184t-178 89v136h-60Z"
            />
          </svg>
        </mat-icon>
      </button>
    }
  `,
  styles: `
    .on {
      color: var(--mat-sys-error);
      outline: 2px solid currentColor;
    }
  `,
})
export class Dictate {
  protected readonly voice = inject(VoiceControlService);

  readonly for = input.required<TextField>();
  protected readonly name = signal('');
  protected readonly on = computed(() => this.voice.dictating() === this.for());

  constructor() {
    // The label may be drawn after this button.
    afterNextRender(() => {
      this.name.set(labelOf(this.for()));
      if (this.voice.supported) {
        this.for().setAttribute('aria-keyshortcuts', 'Alt+G');
      }
    });
  }
}

function labelOf(field: TextField): string {
  const label = field.labels?.[0]?.cloneNode(true) as HTMLElement | undefined;
  label?.querySelectorAll('[aria-hidden=true]').forEach((mark) => mark.remove());
  return squeeze(label?.textContent ?? '') || (field.getAttribute('aria-label') ?? '');
}
