import { Component, afterNextRender, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { assistantIn } from '../auth/access';
import { AuthService } from '../auth/auth.service';
import { squeeze } from '../narrator/narrator';
import { VoiceControlService } from '../voice/voice-control.service';
import type { TextField } from './fields';

/** The microphone next to a text field. Put it right after the field and name the field in `for`. */
@Component({
  selector: 'app-dictate',
  imports: [MatButtonModule, MatIconModule, TranslocoPipe],
  template: `
    @if (offered()) {
      <button
        mat-icon-button
        type="button"
        [class.on]="on()"
        [attr.aria-pressed]="on()"
        [attr.aria-label]="'dictation.button' | transloco: { name: name() }"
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
      --mat-icon-button-icon-color: var(--mat-sys-on-error);

      background: var(--mat-sys-error);
      color: var(--mat-sys-on-error);
      outline: 2px solid var(--mat-sys-error);
      outline-offset: -2px;
    }
  `,
})
export class Dictate {
  protected readonly voice = inject(VoiceControlService);
  private readonly auth = inject(AuthService);
  protected readonly offered = computed(
    () => this.voice.supported && assistantIn(this.auth.mode()),
  );

  readonly for = input.required<TextField>();
  protected readonly name = signal('');
  protected readonly on = computed(() => this.voice.hears(this.for()));

  constructor() {
    // The label may be drawn after this button.
    afterNextRender(() => this.name.set(labelOf(this.for())));
  }
}

function labelOf(field: TextField): string {
  const label = field.labels?.[0]?.cloneNode(true) as HTMLElement | undefined;
  label?.querySelectorAll('[aria-hidden=true]').forEach((mark) => mark.remove());
  return squeeze(label?.textContent ?? '') || (field.getAttribute('aria-label') ?? '');
}
