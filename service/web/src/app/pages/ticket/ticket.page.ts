import { Component, OnInit, computed, inject, input, signal, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { SupportApi } from '../../core/support/support-api';
import { supportErrorKey } from '../../core/support/support-errors';
import { Part, Parts } from '../../core/screens/parts';
import { MAX_TEXT, SupportTicket } from '../../core/support/support.models';
import { News } from '../../core/news/news.service';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { Dictate } from '../../core/dictation/dictate';

/** One support conversation: messages, a reply and closing (`/support/:id`). */
@Component({
  selector: 'app-ticket-page',
  imports: [Dictate, MatButtonModule, Part, Parts, TranslocoPipe, LocalDatePipe],
  templateUrl: './ticket.page.html',
  styleUrl: './ticket.page.scss',
})
export class TicketPage implements OnInit {
  private readonly api = inject(SupportApi);
  private readonly news = inject(News);
  private readonly focus = injectFocusAfterRender();

  readonly id = input.required<string>();

  protected readonly maxText = MAX_TEXT;
  private readonly auth = inject(AuthService);
  protected readonly staff = this.auth.hasAnyRole(['support', 'admin']);
  /** A person with a device first hears the conversation and answers on a screen of its own. */
  protected readonly simple = this.auth.hasAnyRole(['user']);
  protected readonly parts = viewChild(Parts);
  protected readonly ticket = signal<SupportTicket | null>(null);
  protected readonly reply = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  /** The first message is always the owner's. */
  protected readonly isOwner = computed(() => this.ticket()?.messages[0]?.mine ?? false);
  /** Staff cannot write to a closed ticket; the owner's message opens it again. */
  protected readonly canReply = computed(() => {
    const t = this.ticket();
    return t !== null && (t.status !== 'closed' || this.isOwner());
  });

  async ngOnInit(): Promise<void> {
    await this.run(() => this.api.get(this.id()));
  }

  protected setReply(event: Event): void {
    this.reply.set((event.target as HTMLTextAreaElement).value);
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    const text = this.reply().trim();
    if (!text) {
      this.error.set('support.replyRequired');
      return;
    }
    if (await this.run(() => this.api.reply(this.id(), text))) {
      this.reply.set('');
      this.parts()?.open(null);
    }
  }

  protected async close(): Promise<void> {
    if (await this.run(() => this.api.close(this.id()))) {
      this.focus('.status');
    }
  }

  private async run(call: () => Promise<SupportTicket>): Promise<boolean> {
    if (this.busy()) {
      return false;
    }
    this.error.set(null);
    this.busy.set(true);
    try {
      const ticket = await call();
      this.ticket.set(ticket);
      if (this.isOwner()) {
        this.news.read(ticket.id, ticket.updatedAt);
      }
      return true;
    } catch (e) {
      this.error.set(supportErrorKey(e));
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
