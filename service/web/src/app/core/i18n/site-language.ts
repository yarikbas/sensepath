import { DOCUMENT, Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';

export const LANGUAGES = ['uk', 'en'] as const;
export type SiteLanguageId = (typeof LANGUAGES)[number];

const KEY = 'sensepath.language';

/**
 * Ukrainian until the person chooses another one. The language of the browser says little: many people in Ukraine
 * have it in English and do not read English.
 */
export function chosenLanguage(): SiteLanguageId {
  try {
    const saved = localStorage.getItem(KEY);
    return LANGUAGES.find((l) => l === saved) ?? 'uk';
  } catch {
    return 'uk';
  }
}

/** The language the site itself speaks; the device has its own in the settings. */
@Injectable({ providedIn: 'root' })
export class SiteLanguage {
  private readonly document = inject(DOCUMENT);
  private readonly i18n = inject(TranslocoService);

  /** For screen readers: without it they read English with a Ukrainian voice. */
  announce(): void {
    this.document.documentElement.lang = this.i18n.getActiveLang();
  }

  other(): SiteLanguageId {
    return LANGUAGES.find((l) => l !== this.i18n.getActiveLang())!;
  }

  /** The page is loaded anew: a phrase or a name read before must not stay in the old language. */
  change(): void {
    try {
      localStorage.setItem(KEY, this.other());
    } catch {
      return; // without storage the site would come back in the same language
    }
    this.document.location.reload();
  }
}
