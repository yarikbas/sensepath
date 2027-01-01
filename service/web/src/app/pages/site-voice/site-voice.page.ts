import { Component, DestroyRef, inject } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AssistantSwitch, SpeechDetail } from '../../core/assistant/assistant-switch';
import { LANGUAGES, SiteLanguage } from '../../core/i18n/site-language';
import { Narrator } from '../../core/narrator/narrator';
import { normalizeTranscript } from '../../core/voice/voice-command-matcher';
import { VoiceControlService } from '../../core/voice/voice-control.service';

/** The language of the site and who reads it (`/profile/voice`): the site itself or a screen reader. */
@Component({
  selector: 'app-site-voice-page',
  imports: [TranslocoPipe],
  template: `
    <h1>{{ 'pages.siteVoice' | transloco }}</h1>
    <fieldset class="language">
      <legend>{{ 'siteVoice.language' | transloco }}</legend>
      @for (id of languages; track id) {
        <label class="choice" [lang]="id">
          <input
            type="radio"
            name="language"
            [value]="id"
            [checked]="id === language.current()"
            (change)="language.choose(id)"
          />
          {{ 'siteVoice.' + id | transloco }}
        </label>
      }
    </fieldset>
    <fieldset class="detail">
      <legend>{{ 'siteVoice.detail' | transloco }}</legend>
      @for (level of ['full', 'short']; track level) {
        <label class="choice">
          <input
            type="radio"
            name="detail"
            [value]="level"
            [checked]="(level === 'full') === detail.detailed()"
            (change)="detail.choose(level === 'full')"
          />
          {{ 'siteVoice.' + level | transloco }}
        </label>
      }
    </fieldset>
    <fieldset class="reader">
      <legend>{{ 'siteVoice.choose' | transloco }}</legend>
      @for (who of ['self', 'own']; track who) {
        <label class="choice">
          <input
            type="radio"
            name="reader"
            [value]="who"
            [checked]="(who === 'own') === narrator.hasOwnReader()"
            [attr.aria-labelledby]="'reader-' + who"
            [attr.aria-describedby]="'reader-' + who + '-hint'"
            (change)="assistant.readWith(who === 'own')"
          />
          <span>
            <span [id]="'reader-' + who">{{ 'siteVoice.' + who | transloco }}</span>
            <small [id]="'reader-' + who + '-hint'">
              {{ 'siteVoice.' + who + 'Hint' | transloco }}
            </small>
          </span>
        </label>
      }
    </fieldset>
  `,
})
export class SiteVoicePage {
  protected readonly detail = inject(SpeechDetail);
  protected readonly languages = LANGUAGES;
  protected readonly language = inject(SiteLanguage);
  protected readonly narrator = inject(Narrator);
  protected readonly assistant = inject(AssistantSwitch);
  private readonly i18n = inject(TranslocoService);

  constructor() {
    const stop = inject(VoiceControlService).setPageHandler((said) => this.hear(said));
    inject(DestroyRef).onDestroy(stop);
  }

  /** Each language is written in its own letters here, but it is called in the language that is spoken. */
  private hear(transcript: string): string | null {
    const said = normalizeTranscript(transcript);
    const names = this.i18n.translateObject('siteVoice.languageNames') as Record<string, string[]>;
    const id = this.languages.find((language) => names[language].includes(said));
    if (!id) return null;
    if (id === this.language.current()) return this.i18n.translate('siteVoice.sameLanguage');
    this.language.choose(id);
    return '';
  }
}
