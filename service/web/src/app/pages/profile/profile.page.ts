import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { BillingApi } from '../../core/billing/billing-api';
import { formatMoney } from '../../core/billing/billing.models';
import { Choices } from '../choices/choices';

@Component({
  selector: 'app-profile-page',
  imports: [Choices, TranslocoPipe],
  template: `
    <h1>{{ 'profile.title' | transloco }}</h1>
    @if (auth.user(); as user) {
      <dl class="profile intro">
        <dt data-unsaid>{{ 'profile.displayName' | transloco }}</dt>
        <dd data-unsaid>{{ user.displayName }}</dd>
        <dt data-unsaid>{{ 'profile.email' | transloco }}</dt>
        <dd data-unsaid>{{ user.email }}</dd>
        <dt>{{ 'profile.language' | transloco }}</dt>
        <dd>{{ 'settings.languages.' + user.preferredLanguage | transloco }}</dd>
        <dt>{{ 'profile.roles' | transloco }}</dt>
        <dd>{{ roles() }}</dd>
        @if (discount(); as sum) {
          <dt>{{ 'profile.discount' | transloco }}</dt>
          <dd class="discount">
            {{ sum }}<br />
            <small>{{ 'profile.discountHint' | transloco }}</small>
          </dd>
        }
      </dl>
    }
    <app-choices page="profile" />
  `,
  styles: `
    .profile {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 0.5rem 1.5rem;
      margin: 0 0 1rem;
      padding: 1rem 1.25rem;
      border-radius: var(--site-radius);
      border: 1.5px solid var(--site-line);
      background: var(--mat-sys-surface);
    }

    dt {
      color: var(--mat-sys-on-surface-variant);
    }

    dd {
      margin: 0;
      font-weight: 600;
      overflow-wrap: anywhere;
    }

    small {
      font-weight: 400;
    }

    @media (max-width: 30rem) {
      .profile {
        grid-template-columns: 1fr;
        gap: 0;
      }

      dd:not(:last-child) {
        margin-bottom: 0.625rem;
      }
    }
  `,
})
export class ProfilePage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly i18n = inject(TranslocoService);
  private readonly billing = inject(BillingApi);
  /** What an annotator has earned; helpers see it on the page of the subscription. */
  protected readonly discount = signal<string | null>(null);

  protected readonly roles = computed(() =>
    (this.auth.user()?.roles ?? []).map((r) => this.i18n.translate(`roles.${r}`)).join(', '),
  );

  async ngOnInit(): Promise<void> {
    if (this.auth.mode() !== 'annotator') {
      return;
    }
    try {
      const { creditCents, prices } = await this.billing.account();
      this.discount.set(formatMoney(creditCents, prices.currency, this.i18n.getActiveLang()));
    } catch {
      // The rest of the profile is of use without it.
    }
  }
}
