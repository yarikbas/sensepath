import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  booleanAttribute,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { serviceErrorKey } from '../form-utils';
import { AuthService } from '../../core/auth/auth.service';
import { Letter } from '../../core/auth/letter';
import { Dictate } from '../../core/dictation/dictate';
import { VoiceCommandMatcher, normalizeTranscript } from '../../core/voice/voice-command-matcher';
import { buttonsOf, nameOf } from '../../core/dictation/fields';
import { VoiceControlService } from '../../core/voice/voice-control.service';

const WORDS = 3;
/** No word of a spoken password is shorter. */
const SHORTEST = 4;
/** "Мій голосовий пароль …" and the like; a longer phrase is about something else. */
const MOST_WORDS = 7;

/** Silence after which the person is waiting for an answer rather than thinking of the next word. */
const PAUSE_MS = 4000;

type CodeCommand = 'again' | 'clear';

/**
 * The field for the three words from the letter. With the microphone on, the words can just be said,
 * at once or one by one, without going to the field first. The page says above it, in `#letter-sent`,
 * where the letter went; that is read together with the field.
 */
@Component({
  selector: 'app-spoken-code',
  imports: [
    Dictate,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  template: `
    <mat-form-field class="long-name" appearance="outline" subscriptSizing="dynamic">
      <mat-label>{{ 'code.label' | transloco }}</mat-label>
      <input
        matInput
        #field
        [formControl]="control()"
        autocomplete="off"
        autocapitalize="none"
        data-own-voice
        data-words-only
        aria-describedby="letter-sent"
        required
      />
      <app-dictate matSuffix [for]="field" />
      @if (control().hasError('required')) {
        <mat-error role="alert">{{ 'auth.required' | transloco }}</mat-error>
      } @else if (control().hasError('wrong')) {
        <mat-error role="alert" data-field-action>{{ 'code.wrong' | transloco }}</mat-error>
      }
    </mat-form-field>
    <button
      mat-button
      type="button"
      class="again"
      [disabled]="sending()"
      disabledInteractive
      (click)="sendAgain()"
    >
      {{ 'code.again' | transloco }}
    </button>
    <p role="status" class="resent">
      @if (resent(); as key) {
        {{ key | transloco }}
      }
    </p>
  `,
  styles: `
    /* The button of the form follows at once, as far as buttons stand from each other. */
    :host {
      display: block;
      margin-bottom: 0.625rem;
    }
    mat-form-field {
      width: 100%;
    }
    .resent:empty {
      margin: 0;
    }
  `,
})
export class SpokenCode {
  private readonly document = inject(DOCUMENT);
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(TranslocoService);
  private readonly voice = inject(VoiceControlService);
  protected readonly letter = inject(Letter);
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  readonly control = input.required<FormControl<string>>();
  /** The words only fill in the field: what they confirm cannot be taken back. */
  readonly fillOnly = input(false, { transform: booleanAttribute });
  /** All the words have been said, so the form can go on without a button. */
  readonly complete = output<void>();

  protected readonly sending = signal(false);
  protected readonly resent = signal<string | null>(null);
  private heard: string[] = [];
  private pause: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    const remove = this.voice.setPageHandler((text) => this.onVoice(text));
    inject(DestroyRef).onDestroy(() => {
      remove();
      clearTimeout(this.pause);
    });
  }

  /** Shows that these words did not fit; the next ones start anew. */
  refuse(): void {
    clearTimeout(this.pause);
    this.heard = [];
    this.control().setErrors({ wrong: true });
    this.control().markAsTouched();
    // Spoken words are an answer as well, and only an answer can be shown as wrong.
    this.control().markAsDirty();
    this.field().nativeElement.focus();
    this.field().nativeElement.select();
  }

  focus(): void {
    this.field().nativeElement.focus();
  }

  protected async sendAgain(): Promise<void> {
    // The button stays focusable while it waits, so it still gets clicks.
    if (!this.letter.sent() || this.sending()) {
      return;
    }
    this.sending.set(true);
    this.resent.set(null);
    try {
      await this.auth.resendLetter();
      // Only now: until the new letter is on its way the old words still work.
      this.empty();
      this.resent.set('code.resent');
    } catch (e) {
      this.resent.set(serviceErrorKey(e) ?? 'code.stale');
    } finally {
      this.sending.set(false);
    }
  }

  private onVoice(transcript: string): string | null {
    const said = normalizeTranscript(transcript);
    const phrases = this.i18n.translateObject('code.commands') as Record<CodeCommand, string[]>;
    if (phrases.again.includes(said)) {
      void this.sendAgain();
      return '';
    }
    // «Ввести іншу пошту» is three words as well, and it is what a button of this page says.
    if (buttonsOf(this.document, 'area').some((b) => normalizeTranscript(b.name) === said)) {
      return null;
    }
    if (phrases.clear.includes(said)) {
      this.empty();
      return this.i18n.translate('code.cleared');
    }
    // «Далі» is no word of a letter: it goes on with the words that are there or asks for them.
    const next = this.i18n.translateObject('dictation.inField.next') as string[];
    if (next.includes(said)) {
      if (!this.control().value.trim()) return this.i18n.translate('code.sayNow');
      if (this.fillOnly()) return null;
      this.complete.emit();
      return this.i18n.translate('code.checking');
    }
    const form = this.i18n.translateObject('dictation.commands.form') as string[];
    if (form.includes(said)) {
      return this.i18n.translate('code.sayNow');
    }
    const all = said.split(' ').filter(Boolean);
    const filler = this.i18n.translateObject('code.fillerWords') as string[];
    const words = all.filter((word) => !filler.includes(word));
    const commands = this.i18n.translateObject('voice.commands') as Record<string, string[]>;
    // "I do not know" is a phrase, not three words of a letter, and it must not cost a try.
    if (
      all.length > MOST_WORDS ||
      words.length === 0 ||
      words.some((word) => word.length < SHORTEST) ||
      new VoiceCommandMatcher(commands).match(said) !== null
    ) {
      return null;
    }
    clearTimeout(this.pause);
    this.heard.push(...words);
    this.control().setValue(this.heard.join(' '));
    if (this.heard.length < WORDS) {
      // No answer yet: the microphone does not listen while the site speaks.
      this.pause = setTimeout(() => this.askForMore(), PAUSE_MS);
      return '';
    }
    this.heard = [];
    if (this.fillOnly()) {
      const form = this.field().nativeElement.closest('form');
      const submit = form?.querySelector('button[type=submit]');
      return this.i18n.translate('code.filled', {
        words: this.control().value,
        button: submit ? nameOf(submit) : '',
      });
    }
    this.complete.emit();
    return this.i18n.translate('code.checking');
  }

  private askForMore(): void {
    void this.voice.tell(this.i18n.translate('code.more', { words: this.heard.join(' ') }));
  }

  private empty(): void {
    clearTimeout(this.pause);
    this.heard = [];
    this.control().reset('');
  }
}
