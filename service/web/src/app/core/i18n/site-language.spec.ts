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

  const browser = (...languages: string[]) =>
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);

  beforeEach(() => {
    localStorage.clear();
    document.location.reload.mockReset();
    browser('uk-UA', 'en');
  });
  afterEach(() => vi.restoreAllMocks());

  it('is the one of the browser until another one is chosen', () => {
    expect(chosenLanguage()).toBe('uk');
    browser('en-US', 'en', 'uk');
    expect(chosenLanguage()).toBe('uk');
    browser('de-DE', 'en');
    expect(chosenLanguage()).toBe('en');
    localStorage.setItem('sensepath.language', 'xx');
    expect(chosenLanguage()).toBe('en');
    localStorage.setItem('sensepath.language', 'uk');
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

  it('can be named', () => {
    const language = setup('uk');
    expect(language.current()).toBe('uk');
    language.choose('en');
    expect(chosenLanguage()).toBe('en');
    expect(document.location.reload).toHaveBeenCalledTimes(1);
  });

  it('tells screen readers which voice to take', () => {
    setup('en').announce();
    expect(document.documentElement.lang).toBe('en');
  });

  it('stays as it is where nothing can be stored', () => {
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    setup('uk').choose('en');
    expect(document.location.reload).not.toHaveBeenCalled();
    blocked.mockRestore();
  });
});
