import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { TranslatedPaginatorIntl } from './translated-paginator-intl';
import { translocoTesting } from '../../../testing/i18n';

describe('TranslatedPaginatorIntl', () => {
  function create() {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [TranslatedPaginatorIntl],
    });
    TestBed.inject(TranslocoService).setActiveLang('uk');
    return TestBed.inject(TranslatedPaginatorIntl);
  }

  it('labels the paginator buttons in the active language', () => {
    const intl = create();
    expect(intl.nextPageLabel).toBe('Наступна сторінка');
    expect(intl.itemsPerPageLabel).toBe('На сторінці:');
  });

  it('describes the visible range', () => {
    const intl = create();
    expect(intl.getRangeLabel(1, 10, 25)).toBe('11–20 з 25');
    expect(intl.getRangeLabel(0, 10, 0)).toBe('0 з 0');
  });
});
