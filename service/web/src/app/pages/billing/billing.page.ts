import {
  DOCUMENT,
  Component,
  InjectionToken,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { BillingApi } from '../../core/billing/billing-api';
import { billingErrorKey } from '../../core/billing/billing-errors';
import {
  BillingAccount,
  CheckoutForm,
  CheckoutResult,
  Contribution,
  MONTH_CHOICES,
  Payment,
  PaymentStatus,
  formatMoney,
  subscriptionCost,
} from '../../core/billing/billing.models';
import { More, Paged } from '../../core/screens/more';
import { Overview, Part, Parts } from '../../core/screens/parts';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { Dictate } from '../../core/dictation/dictate';

/** What to say to a payer who is back, by the payment's status or by `?paid=` of the test page and of "back" on Stripe's. */
const RETURNED = new Map([
  ['success', 'billing.returned.success'],
  ['failure', 'billing.returned.failure'],
  ['cancelled', 'billing.returned.cancelled'],
]);
const CONFIRMED: Record<PaymentStatus, string> = {
  succeeded: 'billing.returned.success',
  failed: 'billing.returned.failure',
  pending: 'billing.returned.processing',
  refunded: 'billing.paymentStatus.refunded',
};

/**
 * Sends the browser to the payment provider. A relative URL is the web app's own test page (local
 * cluster); a URL without fields is a link; otherwise the provider expects the fields as a POSTed form.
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
      if (Object.keys(form.fields).length === 0) {
        document.location.assign(form.url);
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
  imports: [Dictate, MatButtonModule, More, Overview, Part, Parts, TranslocoPipe, LocalDatePipe],
  templateUrl: './billing.page.html',
  styleUrl: './billing.page.scss',
})
export class BillingPage implements OnInit {
  private readonly api = inject(BillingApi);
  private readonly openCheckout = inject(OPEN_CHECKOUT);
  private readonly i18n = inject(TranslocoService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly usesDevice = inject(AuthService).hasAnyRole(['user']);
  /** Helpers earn a discount with their photos. */
  protected readonly earns = !this.usesDevice;
  protected readonly intro = this.usesDevice
    ? 'billing.payIntroDevice'
    : 'billing.payIntroTraining';

  protected readonly monthChoices = MONTH_CHOICES;
  protected readonly account = signal<BillingAccount | null>(null);
  protected readonly payments = signal<Payment[]>([]);
  protected readonly paid = new Paged(this.payments);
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

  async ngOnInit(): Promise<void> {
    const params = await firstValueFrom(this.route.queryParamMap);
    this.message.set(RETURNED.get(params.get('paid') ?? '') ?? null);
    const checkout = params.get('session_id');
    if (checkout) {
      await this.confirm(checkout);
    }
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

  /** Without a final answer the reference stays in the address, so reloading the page asks again. */
  private async confirm(checkout: string): Promise<void> {
    try {
      const payment = await this.api.confirmPayment(checkout);
      this.message.set(CONFIRMED[payment.status]);
      if (payment.status !== 'pending') {
        void this.router.navigate([], { queryParams: {}, replaceUrl: true });
      }
    } catch (e) {
      this.error.set(billingErrorKey(e));
    }
  }

  private async load(): Promise<void> {
    try {
      const [account, payments, contributions] = await Promise.all([
        this.api.account(),
        this.api.payments(),
        this.earns ? this.api.contributions() : [],
      ]);
      this.account.set(account);
      this.payments.set(payments);
      this.contributions.set(contributions);
    } catch (e) {
      this.error.set(billingErrorKey(e));
    }
  }
}
