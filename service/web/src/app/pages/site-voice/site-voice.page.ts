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
    <p class="intro">{{ 'siteVoice.intro' | transloco }}</p>
    <fieldset>
      <legend>{{ 'siteVoice.choose' | transloco }}</legend>
      @for (who of ['self', 'own']; track who) {
        <label class="choice">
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
    label {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      min-height: 2rem;
      font-weight: 600;
    }
    fieldset p {
      margin-top: 0.375rem;
    }
  `,
})
export class SiteVoicePage {
  protected readonly narrator = inject(Narrator);
  protected readonly assistant = inject(AssistantSwitch);
}
