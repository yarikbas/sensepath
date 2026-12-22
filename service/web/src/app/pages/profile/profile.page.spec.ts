import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ProfilePage } from './profile.page';
import { AuthService } from '../../core/auth/auth.service';
import { UserProfile } from '../../core/auth/auth.models';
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
      providers: [{ provide: AuthService, useValue: { user, hasAnyRole: () => false } }],
    });
    const fixture = TestBed.createComponent(ProfilePage);
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent!;
    expect(text).toContain('olena@example.com');
    expect(text).toContain('Олена');
    expect(text).toContain('Користувач, Розмітник');
    expect(text).toContain('Видалити акаунт');
  });
});
