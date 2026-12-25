import { Component, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { More, Paged } from '../../core/screens/more';
import { Part, Parts } from '../../core/screens/parts';
import { Assistant } from '../../core/assistant/assistant';
import { SupportApi } from '../../core/support/support-api';
import { supportErrorKey } from '../../core/support/support-errors';
import { MAX_SUBJECT, MAX_TEXT, TicketSummary } from '../../core/support/support.models';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { Dictate } from '../../core/dictation/dictate';

/** Ask support a question and see my earlier questions (`/support`). */
@Component({
  selector: 'app-support-page',
  imports: [Dictate, RouterLink, MatButtonModule, More, Part, Parts, TranslocoPipe, LocalDatePipe],
  templateUrl: './support.page.html',
  styleUrl: '../billing/billing.page.scss',
})
export class SupportPage implements OnInit {
  private readonly api = inject(SupportApi);
  private readonly router = inject(Router);
  protected readonly assistant = inject(Assistant);

  /** A person with a device is asked one thing at a time. */
  protected readonly simple = inject(AuthService).hasAnyRole(['user']);
  private readonly parts = viewChild.required(Parts);
  /** The question of the new ticket that is on the screen. */
  protected readonly writing = computed(() => {
    const id = this.parts().now()?.id();
    return id === 'new' || id === 'text' ? id : null;
  });

  protected readonly maxSubject = MAX_SUBJECT;
  protected readonly maxText = MAX_TEXT;
  protected readonly tickets = signal<TicketSummary[] | null>(null);
  protected readonly mine = new Paged(computed(() => this.tickets() ?? []));
  protected readonly subject = signal('');
  protected readonly text = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.tickets.set(await this.api.mine());
    } catch (e) {
      this.error.set(supportErrorKey(e));
    }
  }

  protected setSubject(event: Event): void {
    this.subject.set((event.target as HTMLInputElement).value);
  }

  protected setText(event: Event): void {
    this.text.set((event.target as HTMLTextAreaElement).value);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    const subject = this.subject().trim();
    const text = this.text().trim();
    if (this.simple && this.writing() === 'new' && subject) {
      this.error.set(null);
      this.parts().open('text');
      return;
    }
    if (!subject || !text) {
      this.error.set('support.required');
      return;
    }
    this.error.set(null);
    this.busy.set(true);
    try {
      const ticket = await this.api.open({ subject, text });
      await this.router.navigate(['/support', ticket.id]);
    } catch (e) {
      this.error.set(supportErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }
}
