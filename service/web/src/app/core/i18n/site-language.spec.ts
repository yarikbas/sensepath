import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/i18n';
import { SiteLanguage, chosenLanguage } from './site-language';

describe('SiteLanguage', () => {
  const document = { documentElement: { lang: '' }, location: { reload: vi.fn() } };

  function setup(lang: 'uk' | 'en') {
    TestBed.configureTestingModule({
      imports: [translocoTesting(lang)],
      providers: [{ provide: DOCUMENT, useValue: document }],
    });
    return TestBed.inject(SiteLanguage);
  }

  beforeEach(() => {
    localStorage.clear();
    document.location.reload.mockReset();
  });

  it('is Ukrainian until another one is chosen', () => {
    expect(chosenLanguage()).toBe('uk');
    localStorage.setItem('sensepath.language', 'xx');
    expect(chosenLanguage()).toBe('uk');
  });

  it('is remembered, and the page is loaded anew', () => {
    setup('uk').change();
    expect(chosenLanguage()).toBe('en');
    expect(document.location.reload).toHaveBeenCalledTimes(1);
  });

  it('changes back', () => {
    localStorage.setItem('sensepath.language', 'en');
    setup('en').change();
    expect(chosenLanguage()).toBe('uk');
  });

  it('tells screen readers which voice to take', () => {
    setup('en').announce();
    expect(document.documentElement.lang).toBe('en');
  });

  it('stays as it is where nothing can be stored', () => {
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    setup('uk').change();
    expect(document.location.reload).not.toHaveBeenCalled();
    blocked.mockRestore();
  });
});
