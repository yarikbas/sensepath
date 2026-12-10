import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { SupportApi } from '../../core/support/support-api';
import { supportErrorKey } from '../../core/support/support-errors';
import {
  SupportStats,
  TICKET_STATUSES,
  TicketStatus,
  TicketSummary,
} from '../../core/support/support.models';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';

/** Support staff: tickets by state, longest-waiting first, and the counts (`/support-queue`). */
@Component({
  selector: 'app-support-queue-page',
  imports: [RouterLink, TranslocoPipe, LocalDatePipe],
  templateUrl: './support-queue.page.html',
  styleUrl: '../billing/billing.page.scss',
})
export class SupportQueuePage implements OnInit {
  private readonly api = inject(SupportApi);

  protected readonly statuses = TICKET_STATUSES;
  protected readonly status = signal<TicketStatus | null>('open');
  protected readonly tickets = signal<TicketSummary[] | null>(null);
  protected readonly stats = signal<SupportStats | null>(null);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    await this.load(true);
  }

  protected async setStatus(event: Event): Promise<void> {
    const value = (event.target as HTMLSelectElement).value;
    this.status.set(value ? (value as TicketStatus) : null);
    await this.load(false);
  }

  private async load(withStats: boolean): Promise<void> {
    this.error.set(null);
    try {
      const [tickets, stats] = await Promise.all([
        this.api.queue(this.status()),
        withStats ? this.api.stats() : Promise.resolve(this.stats()),
      ]);
      this.tickets.set(tickets);
      this.stats.set(stats);
    } catch (e) {
      this.error.set(supportErrorKey(e));
    }
  }
}
