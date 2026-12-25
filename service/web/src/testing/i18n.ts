import { TranslocoTestingModule } from '@jsverse/transloco';
import en from '../../public/i18n/en.json';
import uk from '../../public/i18n/uk.json';

/** The real translations, loaded synchronously for tests. */
export const translocoTesting = (lang: 'uk' | 'en' = 'uk') =>
  TranslocoTestingModule.forRoot({
    langs: { uk, en },
    translocoConfig: { availableLangs: ['uk', 'en'], defaultLang: lang },
    preloadLangs: true,
  });
