import {
  Component,
  DestroyRef,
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
import { Unsent } from '../../core/support/unsent';
import { MAX_TEXT, SupportTicket, TicketStatus } from '../../core/support/support.models';
import { FlashPlace } from '../../core/ui/flash';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { Icon } from '../../core/ui/icon';
import { MayHaveUnsaved } from '../../core/ui/unsaved';
import { TICKET_ICONS } from '../support/icons';
import { KeepVoice, sendVoice } from '../support/keep-voice';
import { PageError } from '../../core/ui/page-error';

const COLOURS: Record<TicketStatus, string> = { open: 'wait', answered: 'good', closed: '' };

/** How often the page asks whether support has answered. */
export const TICKET_POLL_MS = 30_000;

/** One request of mine to support: the last answer, a reply and the whole conversation (`/support/:id`). */
@Component({
  selector: 'app-ticket-page',
  imports: [
    PageError,
    Dictate,
    FlashPlace,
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
  host: { '(window:beforeunload)': 'onClosing($event)' },
})
export class TicketPage implements OnInit, MayHaveUnsaved {
  private readonly api = inject(SupportApi);
  private readonly news = inject(News);
  private readonly unsent = inject(Unsent);
  private readonly focus = injectFocusAfterRender();

  readonly id = input.required<string>();
  readonly unsavedText = 'unsaved.message';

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

  constructor() {
    // Whoever waits here for the answer gets no news about it: the news leads to this very page.
    const timer = setInterval(() => document.hidden || void this.refresh(), TICKET_POLL_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  /** The words come back with the page, the recording of them does not. */
  hasUnsaved(): boolean {
    return this.reply().trim() !== '' && this.voice.recorded();
  }

  /** The browser then asks in its own words whether to close the tab. */
  protected onClosing(event: Event): void {
    if (this.reply().trim()) {
      event.preventDefault();
    }
  }

  async ngOnInit(): Promise<void> {
    this.reply.set(this.unsent.of(this.id()));
    await this.run(() => this.api.get(this.id()));
  }

  protected setReply(text: string): void {
    this.reply.set(text);
    this.unsent.keep(this.id(), text);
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
    let isWhole = true;
    const isSent = await this.run(async () => {
      const ticket = await this.api.reply(this.id(), text);
      isWhole = await sendVoice(this.api, this.voice, ticket);
      return ticket;
    });
    if (isSent) {
      this.reply.set('');
      this.unsent.forget(this.id());
      this.said.set(isWhole ? 'support.replySent' : 'support.voiceTooLong');
      this.parts()?.open(null);
    }
  }

  protected async rate(helped: boolean): Promise<void> {
    if (await this.run(() => this.api.rate(this.id(), helped))) {
      this.said.set(helped ? 'support.thanks' : 'support.stillWrong');
      this.focus('.state');
    }
  }

  private async refresh(): Promise<void> {
    const shown = this.ticket();
    if (!shown || this.busy()) {
      return;
    }
    const fresh = await this.api.get(shown.id).catch(() => null);
    // The person may have done something themselves meanwhile.
    if (!fresh || this.ticket() !== shown || fresh.updatedAt === shown.updatedAt) {
      return;
    }
    const answers = (t: SupportTicket) => t.messages.filter((m) => m.fromStaff).length;
    const isAnswered = answers(fresh) > answers(shown);
    this.ticket.set(fresh);
    this.news.read(fresh.id, fresh.updatedAt);
    if (isAnswered) {
      this.said.set('support.hasAnswered');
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
