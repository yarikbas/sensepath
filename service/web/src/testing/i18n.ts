import { TranslocoTestingModule } from '@jsverse/transloco';
import uk from '../../public/i18n/uk.json';

/** Real Ukrainian translations, loaded synchronously for tests. */
export const translocoTesting = () =>
  TranslocoTestingModule.forRoot({
    langs: { uk },
    translocoConfig: { availableLangs: ['uk'], defaultLang: 'uk' },
    preloadLangs: true,
  });
