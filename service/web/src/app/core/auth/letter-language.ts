import { Injectable, effect, inject } from '@angular/core';
import { SiteLanguage } from '../i18n/site-language';
import { AuthService } from './auth.service';

/** Letters are written in the language the person uses the site in, not in that of the registration. */
@Injectable({ providedIn: 'root' })
export class LetterLanguage {
  private readonly auth = inject(AuthService);
  private readonly site = inject(SiteLanguage);

  constructor() {
    effect(() => {
      const known = this.auth.user()?.preferredLanguage;
      // The site is loaded anew when its language changes, so this is asked again then.
      if (known && known !== this.site.current()) {
        void this.auth.setLanguage(this.site.current());
      }
    });
  }
}
