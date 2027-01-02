import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SiteLanguage } from '../i18n/site-language';
import { AuthService } from './auth.service';
import { LetterLanguage } from './letter-language';

describe('LetterLanguage', () => {
  it('follows the language of the site once somebody is signed in', () => {
    const user = signal<{ preferredLanguage: string } | null>(null);
    const setLanguage = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user, setLanguage } },
        { provide: SiteLanguage, useValue: { current: () => 'en' } },
      ],
    });
    TestBed.inject(LetterLanguage);
    TestBed.tick();
    expect(setLanguage).not.toHaveBeenCalled();

    user.set({ preferredLanguage: 'en' });
    TestBed.tick();
    expect(setLanguage).not.toHaveBeenCalled();

    user.set({ preferredLanguage: 'uk' });
    TestBed.tick();
    expect(setLanguage).toHaveBeenCalledExactlyOnceWith('en');
  });
});
