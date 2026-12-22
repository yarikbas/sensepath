import {
  DOCUMENT,
  Component,
  InjectionToken,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { BillingApi } from '../../core/billing/billing-api';
import { billingErrorKey } from '../../core/billing/billing-errors';
import {
  BillingAccount,
  CheckoutForm,
  CheckoutResult,
  Contribution,
  MONTH_CHOICES,
  Payment,
  formatMoney,
  subscriptionCost,
} from '../../core/billing/billing.models';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';

/**
 * Sends the browser to the payment provider. A relative URL is the web app's own test page (local
 * cluster); anything else is the provider's page, which expects the fields as a POSTed form.
 */
export const OPEN_CHECKOUT = new InjectionToken<(form: CheckoutForm) => void>('OPEN_CHECKOUT', {
  factory: () => {
    const document = inject(DOCUMENT);
    const router = inject(Router);
    return (form: CheckoutForm) => {
      if (form.url.startsWith('/')) {
        void router.navigate([form.url], { queryParams: form.fields });
        return;
      }
      const element = document.createElement('form');
      element.method = 'POST';
      element.action = form.url;
      for (const [name, value] of Object.entries(form.fields)) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        input.value = value;
        element.appendChild(input);
      }
      document.body.appendChild(element);
      element.submit();
    };
  },
});

/** Trial and subscription state, paying (also for someone else), the device, history and discounts (`/billing`). */
@Component({
  selector: 'app-billing-page',
  imports: [MatButtonModule, TranslocoPipe, LocalDatePipe],
  templateUrl: './billing.page.html',
  styleUrl: './billing.page.scss',
})
export class BillingPage implements OnInit {
  private readonly api = inject(BillingApi);
  private readonly openCheckout = inject(OPEN_CHECKOUT);
  private readonly i18n = inject(TranslocoService);

  protected readonly monthChoices = MONTH_CHOICES;
  protected readonly account = signal<BillingAccount | null>(null);
  protected readonly payments = signal<Payment[]>([]);
  protected readonly contributions = signal<Contribution[]>([]);
  protected readonly months = signal(1);
  protected readonly useCredits = signal(true);
  protected readonly beneficiary = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly message = signal<string | null>(null);

  protected readonly cost = computed(() => {
    const a = this.account();
    return a ? subscriptionCost(this.months(), a.prices, a.creditCents, this.useCredits()) : null;
  });

  constructor() {
    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed())
      .subscribe((params) => {
        const paid = params.get('paid');
        if (paid === 'success' || paid === 'failure') {
          this.message.set(`billing.returned.${paid}`);
        }
      });
  }

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected money(cents: number): string {
    return formatMoney(cents, this.account()?.prices.currency ?? 'USD', this.i18n.getActiveLang());
  }

  protected setMonths(event: Event): void {
    this.months.set(Number((event.target as HTMLSelectElement).value));
  }

  protected setUseCredits(event: Event): void {
    this.useCredits.set((event.target as HTMLInputElement).checked);
  }

  protected setBeneficiary(event: Event): void {
    this.beneficiary.set((event.target as HTMLInputElement).value);
  }

  protected async pay(): Promise<void> {
    const email = this.beneficiary().trim();
    await this.checkout(() =>
      this.api.subscribe({
        months: this.months(),
        useCredits: this.useCredits(),
        beneficiaryEmail: email || null,
      }),
    );
  }

  protected async buyDevice(): Promise<void> {
    await this.checkout(() => this.api.buyDevice());
  }

  private async checkout(start: () => Promise<CheckoutResult>): Promise<void> {
    this.error.set(null);
    this.message.set(null);
    this.busy.set(true);
    try {
      const result = await start();
      if (result.checkout) {
        this.openCheckout(result.checkout);
        return;
      }
      this.message.set('billing.paidWithCredits');
      await this.load();
    } catch (e) {
      this.error.set(billingErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }

  private async load(): Promise<void> {
    try {
      const [account, payments, contributions] = await Promise.all([
        this.api.account(),
        this.api.payments(),
        this.api.contributions(),
      ]);
      this.account.set(account);
      this.payments.set(payments);
      this.contributions.set(contributions);
    } catch (e) {
      this.error.set(billingErrorKey(e));
    }
  }
}
