import { Component, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

/** Where the letter with the three words went. The address is seen, but the site does not say it. */
@Component({
  selector: 'app-letter-sent',
  imports: [TranslocoPipe],
  template: `
    <p id="letter-sent">
      {{ 'code.sent' | transloco }}
      <span data-unsaid>{{ 'code.address' | transloco: { email: email() } }}</span>
    </p>
  `,
})
export class LetterSent {
  readonly email = input.required<string>();
}
