import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { BillingApi } from '../../core/billing/billing-api';
import { Prices } from '../../core/billing/billing.models';
import { Confirm } from '../../core/ui/confirm';
import { ACCOUNT } from '../../../testing/billing';
import { translocoTesting } from '../../../testing/i18n';
import { PricesPage } from './prices.page';

describe('PricesPage', () => {
  const api = { prices: vi.fn(), changePrices: vi.fn() };
  const confirm = { ask: vi.fn() };

  async function setup(prices: Prices | HttpErrorResponse = ACCOUNT.prices) {
    api.prices.mockReset();
    api.changePrices
      .mockReset()
      .mockImplementation(async (body: object) => ({ ...ACCOUNT.prices, ...body }));
    confirm.ask.mockReset().mockResolvedValue(true);
    if (prices instanceof HttpErrorResponse) {
      api.prices.mockRejectedValue(prices);
    } else {
      api.prices.mockResolvedValue(prices);
    }
    await TestBed.configureTestingModule({
      imports: [PricesPage, translocoTesting()],
      providers: [
        { provide: BillingApi, useValue: api },
        { provide: Confirm, useValue: confirm },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PricesPage);
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const field = (name: string) => el.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    return {
      el,
      field,
      page: fixture.componentInstance,
      type: (name: string, value: string) => {
        field(name).value = value;
        field(name).dispatchEvent(new Event('input'));
        fixture.detectChanges();
      },
      save: async () => {
        el.querySelector('form')!.dispatchEvent(new Event('submit'));
        await fixture.whenStable();
        fixture.detectChanges();
      },
    };
  }

  it('shows what applies now', async () => {
    const { field, el } = await setup();

    expect([field('month').value, field('trial').value]).toEqual(['5', '30']);
    expect(el.textContent).toContain('Місяць підписки, USD');
  });

  it('reads out the old and the new prices before it saves them', async () => {
    const { type, save, el, page } = await setup();
    type('month', '7,50');
    expect(page.hasUnsaved()).toBe(true);

    await save();

    const { params, text } = confirm.ask.mock.calls[0][0];
    // The trial stays as it was, so it is not asked about.
    expect(text).toBe('prices.confirmMonth');
    expect(params.month).toContain('7,50');
    expect(params.oldMonth).toContain('5,00');
    expect(api.changePrices).toHaveBeenCalledWith({
      monthlyCents: 750,
      trialDays: 30,
    });
    expect(el.querySelector('[role="status"]')!.textContent).toContain('Нові ціни діють');
    expect(page.hasUnsaved()).toBe(false);
  });

  it('keeps what was typed when the admin changes their mind', async () => {
    const { type, save, field } = await setup();
    confirm.ask.mockResolvedValue(false);
    type('month', '99');

    await save();

    expect(api.changePrices).not.toHaveBeenCalled();
    expect(field('month').value).toBe('99');
  });

  it.each([
    ['month', '0', 'Введіть суму'],
    ['month', 'п’ять', 'Введіть суму'],
    ['month', '10000,01', 'Введіть суму'],
    ['month', '0,30', 'не приймає менше'],
    ['trial', '366', 'ціле число'],
    ['trial', '-1', 'ціле число'],
  ])('does not take %s = %s', async (name, value, message) => {
    const { type, save, field, el } = await setup({ ...ACCOUNT.prices, minimumCents: 50 });
    type(name, value);

    await save();

    expect(confirm.ask).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field(name));
    expect(el.querySelector('mat-error')!.textContent).toContain(message);
  });

  it('has nothing to ask when nothing has changed', async () => {
    const { type, save, el } = await setup();
    type('month', '5,00');

    await save();

    expect(confirm.ask).not.toHaveBeenCalled();
    expect(el.querySelector('[role="status"]')!.textContent).toContain('Нічого не змінено');
  });

  it('takes no typing while the prices are being saved', async () => {
    const { type, save, field } = await setup();
    let open: boolean[] = [];
    api.changePrices.mockImplementation(async (wanted) => {
      open = ['month', 'trial'].map((name) => !field(name).disabled);
      return { ...ACCOUNT.prices, ...wanted };
    });
    type('month', '6');

    await save();

    expect(open).toEqual([false, false]);
    expect(field('month').disabled).toBe(false);
    expect(field('month').value).toBe('6');
  });

  it('says that the old prices still apply when saving fails', async () => {
    const { type, save, el, field } = await setup();
    api.changePrices.mockRejectedValue(new HttpErrorResponse({ status: 400 }));
    type('month', '6');

    await save();

    expect(el.querySelector('[role="alert"]')!.textContent).toContain('Старі ціни діють далі');
    expect(field('month').value).toBe('6');
  });

  it('shows no form without the present prices', async () => {
    const { el } = await setup(new HttpErrorResponse({ status: 500 }));

    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(el.querySelector('form')).toBeNull();
  });
});
