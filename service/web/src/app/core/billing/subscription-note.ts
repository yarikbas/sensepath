import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { BillingApi } from './billing-api';

/** Says that nothing can be saved without a subscription before the person has done the work. */
@Component({
  selector: 'app-subscription-note',
  imports: [MatButtonModule, RouterLink, TranslocoPipe],
  template: `
    @if (hasEnded()) {
      <p class="ended">{{ 'billing.endedNote' | transloco }}</p>
      <a mat-stroked-button routerLink="/billing" [queryParams]="{ part: 'pay' }">{{
        'billing.payNow' | transloco
      }}</a>
    }
  `,
})
export class SubscriptionNote implements OnInit {
  private readonly api = inject(BillingApi);

  protected readonly hasEnded = signal(false);

  async ngOnInit(): Promise<void> {
    try {
      this.hasEnded.set((await this.api.account()).status === 'expired');
    } catch {
      // The page is of use without it, and a refusal to save tells the same.
    }
  }
}
