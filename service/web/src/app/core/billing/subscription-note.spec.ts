import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { translocoTesting } from '../../../testing/i18n';
import { BillingApi } from './billing-api';
import { SubscriptionNote } from './subscription-note';

describe('SubscriptionNote', () => {
  async function show(account: () => Promise<unknown>) {
    TestBed.configureTestingModule({
      imports: [SubscriptionNote, translocoTesting()],
      providers: [provideRouter([]), { provide: BillingApi, useValue: { account } }],
    });
    const fixture = TestBed.createComponent(SubscriptionNote);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('leads to the payment once the subscription has ended', async () => {
    const el = await show(async () => ({ status: 'expired' }));
    expect(el.textContent).toContain('зберегти зміни не вийде');
    expect(el.querySelector('a')!.getAttribute('href')).toBe('/billing?part=pay');
  });

  it('says nothing while it works or when nobody knows', async () => {
    expect((await show(async () => ({ status: 'trial' }))).textContent.trim()).toBe('');
    TestBed.resetTestingModule();
    expect((await show(() => Promise.reject(new Error()))).textContent.trim()).toBe('');
  });
});
