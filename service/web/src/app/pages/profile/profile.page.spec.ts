import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { ProfilePage } from './profile.page';
import { AuthService } from '../../core/auth/auth.service';
import { UserProfile } from '../../core/auth/auth.models';
import { fakeAuth } from '../../../testing/auth';
import { translocoTesting } from '../../../testing/i18n';

describe('ProfilePage', () => {
  it('shows the profile with translated role names', async () => {
    const user = signal<UserProfile | null>({
      id: '1',
      email: 'olena@example.com',
      displayName: 'Олена',
      preferredLanguage: 'uk',
      roles: ['user', 'annotator'],
    });
    TestBed.configureTestingModule({
      imports: [ProfilePage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { ...fakeAuth('user', 'annotator'), user } },
      ],
    });
    const fixture = TestBed.createComponent(ProfilePage);
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent!;
    expect(text).toContain('olena@example.com');
    expect(text).toContain('Олена');
    expect(text).toContain('Користувач пристрою, Розмітник');
    expect(text).toContain('Видалення акаунта');
    expect(text).toContain('Режим сайту');
    expect(text).toContain('Підписка');
    expect(text).toContain('Вийти з акаунта');
  });
});
