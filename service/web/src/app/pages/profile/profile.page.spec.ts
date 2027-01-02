import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { ProfilePage } from './profile.page';
import { BillingApi } from '../../core/billing/billing-api';
import { AuthService } from '../../core/auth/auth.service';
import { UserProfile } from '../../core/auth/auth.models';
import { ACCOUNT } from '../../../testing/billing';
import { fakeAuth } from '../../../testing/auth';
import { translocoTesting } from '../../../testing/i18n';

describe('ProfilePage', () => {
  it('tells an annotator what they have earned', async () => {
    TestBed.configureTestingModule({
      imports: [ProfilePage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: fakeAuth('annotator') },
        { provide: BillingApi, useValue: { account: async () => ACCOUNT } },
      ],
    });
    const fixture = TestBed.createComponent(ProfilePage);
    await fixture.whenStable();
    fixture.detectChanges();
    const discount = (fixture.nativeElement as HTMLElement).querySelector('.discount')!;
    expect(discount.textContent).toContain('1,20');
  });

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
        { provide: BillingApi, useValue: {} },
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
    expect(text).toContain('Режим на сайті');
    expect(text).toContain('Підписка');
    expect(text).toContain('Вийти з акаунта');
  });
});
