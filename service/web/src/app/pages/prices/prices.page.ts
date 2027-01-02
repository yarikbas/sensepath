import { Component, ElementRef, OnInit, inject, signal, viewChild } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { BillingApi } from '../../core/billing/billing-api';
import { ChangePrices, Prices, formatMoney, parseMoney } from '../../core/billing/billing.models';
import { Confirm } from '../../core/ui/confirm';
import { MayHaveUnsaved } from '../../core/ui/unsaved';
import { focusFirstInvalid, commonErrorKey } from '../form-utils';
import { PageError } from '../../core/ui/page-error';

/** The same limits as in the billing domain (`BillingSettings`). */
const MAX_PRICE_CENTS = 1_000_000;
const MAX_TRIAL_DAYS = 365;

const toText = (cents: number): string => (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2);

/** What a month costs, and how long the trial is (`/admin/prices`). */
@Component({
  selector: 'app-prices-page',
  imports: [
    PageError,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  templateUrl: './prices.page.html',
  styleUrl: './prices.page.scss',
})
export class PricesPage implements OnInit, MayHaveUnsaved {
  private readonly api = inject(BillingApi);
  private readonly confirm = inject(Confirm);
  private readonly i18n = inject(TranslocoService);
  private readonly formRef = viewChild<ElementRef<HTMLFormElement>>('formEl');

  protected readonly maxPrice = MAX_PRICE_CENTS / 100;
  protected readonly maxTrial = MAX_TRIAL_DAYS;

  /** What applies now, as the service says. */
  protected readonly current = signal<Prices | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly message = signal<string | null>(null);

  private readonly sum = (control: AbstractControl<string>): ValidationErrors | null => {
    const cents = parseMoney(control.value);
    if (cents === null || cents <= 0 || cents > MAX_PRICE_CENTS) {
      return { sum: true };
    }
    return cents < (this.current()?.minimumCents ?? 0) ? { minimum: true } : null;
  };

  private readonly days = (control: AbstractControl<string>): ValidationErrors | null =>
    /^\d{1,3}$/.test(control.value.trim()) && Number(control.value) <= MAX_TRIAL_DAYS
      ? null
      : { days: true };

  protected readonly form = inject(FormBuilder).nonNullable.group({
    month: ['', this.sum],
    trial: ['', this.days],
  });

  async ngOnInit(): Promise<void> {
    try {
      this.show(await this.api.prices());
    } catch (e) {
      this.error.set(commonErrorKey(e) ?? 'prices.loadFailed');
    }
  }

  hasUnsaved(): boolean {
    return this.form.dirty;
  }

  protected minimum(): string {
    const now = this.current();
    return now ? this.money(now.minimumCents, now) : '';
  }

  async save(): Promise<void> {
    const now = this.current();
    if (!now || this.busy()) {
      return;
    }
    this.error.set(null);
    this.message.set(null);
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      focusFirstInvalid(this.formRef()!.nativeElement);
      return;
    }
    const wanted = this.typed();
    if (wanted.monthlyCents === now.monthlyCents && wanted.trialDays === now.trialDays) {
      this.form.markAsPristine();
      this.message.set('prices.same');
      return;
    }
    this.busy.set(true);
    // What is typed while the answer is on its way would be lost.
    this.form.disable();
    try {
      if (await this.sure(now, wanted)) {
        this.show(await this.api.changePrices(wanted));
        this.message.set('prices.saved');
      }
    } catch (e) {
      this.error.set(commonErrorKey(e) ?? 'prices.saveFailed');
    } finally {
      this.form.enable();
      this.busy.set(false);
    }
  }

  /** Everybody pays these prices from the next minute on, so the old and the new ones are read out first. */
  private sure(now: Prices, wanted: ChangePrices): Promise<boolean> {
    const isMonthSame = wanted.monthlyCents === now.monthlyCents;
    const isTrialSame = wanted.trialDays === now.trialDays;
    return this.confirm.ask({
      title: 'prices.confirmTitle',
      text: `prices.confirm${isTrialSame ? 'Month' : isMonthSame ? 'Trial' : 'Text'}`,
      action: 'prices.confirm',
      params: {
        month: this.money(wanted.monthlyCents, now),
        oldMonth: this.money(now.monthlyCents, now),
        trial: wanted.trialDays,
        oldTrial: now.trialDays,
      },
    });
  }

  private typed(): ChangePrices {
    const { month, trial } = this.form.getRawValue();
    return {
      monthlyCents: parseMoney(month)!,
      trialDays: Number(trial),
    };
  }

  private show(prices: Prices): void {
    this.current.set(prices);
    this.form.reset({
      month: toText(prices.monthlyCents),
      trial: String(prices.trialDays),
    });
  }

  private money(cents: number, prices: Prices): string {
    return formatMoney(cents, prices.currency, this.i18n.getActiveLang());
  }
}
