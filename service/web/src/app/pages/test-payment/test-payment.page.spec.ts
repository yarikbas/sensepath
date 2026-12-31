import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { TestPaymentPage } from './test-payment.page';
import { BillingApi } from '../../core/billing/billing-api';
import { translocoTesting } from '../../../testing/i18n';

describe('TestPaymentPage', () => {
  const api = { reportTestPayment: vi.fn() };

  async function setup(withOrder = true) {
    api.reportTestPayment.mockReset().mockResolvedValue(undefined);
    await TestBed.configureTestingModule({
      imports: [TestPaymentPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: BillingApi, useValue: api },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: convertToParamMap(
                withOrder
                  ? {
                      order_id: 'pay9',
                      amount: '13.80',
                      currency: 'USD',
                      description: 'SensePath subscription, 3 month(s)',
                    }
                  : {},
              ),
            },
          },
        },
      ],
    }).compileComponents();
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(TestPaymentPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, router };
  }

  it('omits the order line when there are no payment details', async () => {
    const { el } = await setup(false);
    expect(el.querySelector('.order')).toBeNull();
    expect(el.textContent).not.toContain('·');
  });

  it('says that no money moves and reports the chosen result', async () => {
    const { fixture, el, router } = await setup();
    expect(el.textContent).toContain('Тестова оплата');
    expect(el.textContent).toContain('13.80 USD');

    el.querySelector<HTMLButtonElement>('button.succeed')!.click();
    await fixture.whenStable();

    expect(api.reportTestPayment).toHaveBeenCalledWith('pay9', 'success');
    expect(router.navigate).toHaveBeenCalledWith(['/billing'], {
      queryParams: { paid: 'success' },
    });
  });

  it('can decline', async () => {
    const { fixture, el } = await setup();
    el.querySelector<HTMLButtonElement>('button.decline')!.click();
    await fixture.whenStable();
    expect(api.reportTestPayment).toHaveBeenCalledWith('pay9', 'failure');
  });
});
