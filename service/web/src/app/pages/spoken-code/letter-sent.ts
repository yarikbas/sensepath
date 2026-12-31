import { Component, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

/** Where the letter with the three words went. The address is seen, but the site does not say it. */
@Component({
  selector: 'app-letter-sent',
  imports: [TranslocoPipe],
  template: `
    <p id="letter-sent" data-on-request>
      @if (!known()) {
        {{ 'code.onlyKnown' | transloco }}
      }
      {{ 'code.sent' | transloco }}
      <span data-unsaid>{{ 'code.address' | transloco: { email: email() } }}</span>
    </p>
  `,
})
export class LetterSent {
  readonly email = input.required<string>();
  /** There is an account with this address. The server does not say so to a guest. */
  readonly known = input(false);
}
