import {
  Component,
  ElementRef,
  OnInit,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { Dictate } from '../../core/dictation/dictate';
import { SpokenNote } from '../../core/dictation/spoken-note';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { News } from '../../core/news/news.service';
import { Overview, Part, Parts } from '../../core/screens/parts';
import { SupportApi } from '../../core/support/support-api';
import { supportErrorKey } from '../../core/support/support-errors';
import { MAX_TEXT, SupportTicket, TicketStatus } from '../../core/support/support.models';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { Icon } from '../../core/ui/icon';
import { TICKET_ICONS } from '../support/icons';
import { KeepVoice, sendVoice } from '../support/keep-voice';

const COLOURS: Record<TicketStatus, string> = { open: 'wait', answered: 'good', closed: '' };

/** One request of mine to support: the last answer, a reply and the whole conversation (`/support/:id`). */
@Component({
  selector: 'app-ticket-page',
  imports: [
    Dictate,
    Icon,
    KeepVoice,
    LocalDatePipe,
    MatButtonModule,
    Overview,
    Part,
    Parts,
    TranslocoPipe,
  ],
  templateUrl: './ticket.page.html',
  styleUrls: ['./ticket.page.scss', '../support/write.scss'],
})
export class TicketPage implements OnInit {
  private readonly api = inject(SupportApi);
  private readonly news = inject(News);
  private readonly focus = injectFocusAfterRender();

  readonly id = input.required<string>();

  protected readonly maxText = MAX_TEXT;
  protected readonly icons = TICKET_ICONS;
  protected readonly colours = COLOURS;
  /** A person with a device first hears the last words and answers on a screen of its own. */
  protected readonly simple = inject(AuthService).hasAnyRole(['user']);
  /** Who sees the page reads the conversation from the start and writes below it. */
  protected readonly order = this.simple ? ['reply', 'talk'] : ['talk', 'reply'];
  private readonly parts = viewChild(Parts);
  private readonly replyField = viewChild<string, ElementRef<HTMLTextAreaElement>>('replyField', {
    read: ElementRef,
  });
  protected readonly voice = new SpokenNote(computed(() => this.replyField()?.nativeElement));

  protected readonly ticket = signal<SupportTicket | null>(null);
  protected readonly reply = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** What has just come of a press. */
  protected readonly said = signal<string | null>(null);

  /** Everything support has written since the person wrote last; before the answer, the words of the person. */
  protected readonly latest = computed(() => {
    const messages = this.ticket()?.messages ?? [];
    const lastOwn = messages.map((m) => m.fromStaff).lastIndexOf(false);
    const answers = messages.slice(lastOwn + 1);
    return answers.length > 0 ? answers : messages.slice(lastOwn);
  });
  protected readonly isAnswered = computed(() => this.latest().at(-1)?.fromStaff ?? false);

  async ngOnInit(): Promise<void> {
    await this.run(() => this.api.get(this.id()));
  }

  protected setReply(text: string): void {
    this.reply.set(text);
    if (!text && this.voice.recorded()) {
      void this.voice.drop();
    }
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    const text = this.reply().trim();
    if (!text) {
      this.error.set('support.replyRequired');
      this.replyField()?.nativeElement.focus();
      return;
    }
    const isSent = await this.run(async () => {
      const ticket = await this.api.reply(this.id(), text);
      await sendVoice(this.api, this.voice, ticket);
      return ticket;
    });
    if (isSent) {
      this.reply.set('');
      this.said.set('support.replySent');
      this.parts()?.open(null);
    }
  }

  protected async rate(helped: boolean): Promise<void> {
    if (await this.run(() => this.api.rate(this.id(), helped))) {
      this.said.set(helped ? 'support.thanks' : 'support.stillWrong');
      this.focus('.state');
    }
  }

  private async run(call: () => Promise<SupportTicket>): Promise<boolean> {
    if (this.busy()) {
      return false;
    }
    this.error.set(null);
    this.said.set(null);
    this.busy.set(true);
    try {
      const ticket = await call();
      this.ticket.set(ticket);
      this.news.read(ticket.id, ticket.updatedAt);
      return true;
    } catch (e) {
      this.error.set(supportErrorKey(e));
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
