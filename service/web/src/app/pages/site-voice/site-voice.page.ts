import { Component, inject } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { AssistantSwitch } from '../../core/assistant/assistant-switch';
import { Narrator } from '../../core/narrator/narrator';

/** Who reads the site to the person (`/profile/voice`): the site itself or their own screen reader. */
@Component({
  selector: 'app-site-voice-page',
  imports: [TranslocoPipe],
  template: `
    <h1>{{ 'pages.siteVoice' | transloco }}</h1>
    <p>{{ 'siteVoice.intro' | transloco }}</p>
    <fieldset>
      <legend>{{ 'siteVoice.choose' | transloco }}</legend>
      @for (who of ['self', 'own']; track who) {
        <label>
          <input
            type="radio"
            name="reader"
            [value]="who"
            [checked]="(who === 'own') === narrator.hasOwnReader()"
            [attr.aria-describedby]="'reader-' + who"
            (change)="assistant.readWith(who === 'own')"
          />
          {{ 'siteVoice.' + who | transloco }}
        </label>
        <p [id]="'reader-' + who">{{ 'siteVoice.' + who + 'Hint' | transloco }}</p>
      }
    </fieldset>
  `,
  styles: `
    fieldset {
      border: 1px solid var(--mat-sys-outline);
      border-radius: 8px;
    }
    label {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      min-height: 2rem;
      font-weight: 600;
    }
    p {
      margin: 0 0 0.75rem;
    }
  `,
})
export class SiteVoicePage {
  protected readonly narrator = inject(Narrator);
  protected readonly assistant = inject(AssistantSwitch);
}
