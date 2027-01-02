import { DOCUMENT, Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';

export const LANGUAGES = ['uk', 'en'] as const;
export type SiteLanguageId = (typeof LANGUAGES)[number];

const KEY = 'sensepath.language';

/**
 * What the person has chosen here, else the language of the browser. Many people in Ukraine keep the
 * browser itself in English, so Ukrainian anywhere among the languages they read is enough.
 */
export function chosenLanguage(): SiteLanguageId {
  return saved() ?? (navigator.languages.some((l) => /^uk\b/i.test(l)) ? 'uk' : 'en');
}

function saved(): SiteLanguageId | undefined {
  try {
    const language = localStorage.getItem(KEY);
    return LANGUAGES.find((l) => l === language);
  } catch {
    return undefined;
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

  current(): SiteLanguageId {
    return LANGUAGES.find((l) => l === this.i18n.getActiveLang())!;
  }

  /** From one to the other, as people ask for it by voice. */
  change(): void {
    this.choose(LANGUAGES.find((l) => l !== this.current())!);
  }

  /** The page is loaded anew: a phrase or a name read before must not stay in the old language. */
  choose(language: SiteLanguageId): void {
    try {
      localStorage.setItem(KEY, language);
    } catch {
      return; // without storage the site would come back in the same language
    }
    this.document.location.reload();
  }
}
