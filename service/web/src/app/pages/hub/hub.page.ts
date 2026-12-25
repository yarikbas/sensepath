import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Choices } from '../choices/choices';

/** A page that only leads further, e.g. `/device`: what is here and a few choices (core/site-map). */
@Component({
  selector: 'app-hub-page',
  imports: [Choices, TranslocoPipe],
  template: `
    <h1>{{ 'pages.' + page | transloco }}</h1>
    <p class="intro">{{ 'assistant.hints.' + page | transloco }}</p>
    <app-choices [page]="page" leading />
  `,
})
export class HubPage {
  protected readonly page = inject(ActivatedRoute).snapshot.title!.replace('pages.', '');
}
