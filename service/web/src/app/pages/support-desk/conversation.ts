import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { StaffSupportApi } from '../../core/support/staff-support-api';
import { SupportApi } from '../../core/support/support-api';
import { supportErrorKey } from '../../core/support/support-errors';
import {
  Colleague,
  MAX_QUESTION,
  MAX_TEXT,
  PersonDevices,
  QuickReply,
  SupportTicket,
} from '../../core/support/support.models';
import { injectFocusAfterRender } from '../../core/ui/focus';
import type { Box } from './support-desk.page';
import { Unsent } from '../../core/support/unsent';

/** A small form under the reply. One is open at a time. */
type Panel = 'hand' | 'admin' | 'question';

/** A request about the ticket with this number, which answers with the ticket as it is now. */
type Action = (id: string) => Promise<SupportTicket>;

/** How often the open ticket is asked for: the person may write again. */
export const TICKET_POLL_MS = 30_000;

/** One ticket for the team: the messages, the reply and what is known about the person. */
@Component({
  selector: 'app-conversation',
  imports: [RouterLink, MatButtonModule, TranslocoPipe, LocalDatePipe],
  templateUrl: './conversation.html',
  styleUrl: './conversation.scss',
})
export class Conversation {
  private readonly auth = inject(AuthService);
  private readonly api = inject(StaffSupportApi);
  private readonly tickets = inject(SupportApi);
  private readonly i18n = inject(TranslocoService);
  private readonly focus = injectFocusAfterRender();

  readonly id = input.required<string>();
  readonly box = input.required<Box>();
  readonly changed = output<void>();
  /** Closed, so there is nothing more to do here. */
  readonly finished = output<void>();

  protected readonly maxText = MAX_TEXT;
  protected readonly maxQuestion = MAX_QUESTION;
  protected readonly ticket = signal<SupportTicket | null>(null);
  protected readonly person = signal<PersonDevices | 'unknown' | null>(null);
  protected readonly quickReplies = signal<QuickReply[]>([]);
  protected readonly colleagues = signal<Colleague[] | null>(null);
  protected readonly reply = signal('');
  protected readonly panel = signal<Panel | null>(null);
  /** Tickets with an action on its way. Another ticket can be opened and answered meanwhile. */
  private readonly pending = signal<ReadonlySet<string>>(new Set());
  protected readonly busy = computed(() => this.pending().has(this.id()));
  protected readonly error = signal<string | null>(null);
  /** The subject of a ticket whose action failed after another one was opened. Stays until the next is opened. */
  protected readonly missed = signal<string | null>(null);
  protected readonly status = signal<string | null>(null);
  /** The sound that is open: its message and an address for the player. */
  protected readonly sound = signal<{ message: string; url: string } | null>(null);
  private readonly unsent = inject(Unsent);
  /** The ticket whose reply is in the field. */
  private opened: string | null = null;
  protected readonly isSaving = signal(false);

  protected readonly admin = computed(() => this.box() === 'admin');
  /** Nobody of the team answers themselves: the server refuses it. */
  protected readonly own = computed(() => {
    const ticket = this.ticket();
    return !!ticket && ticket.ownerId === this.auth.user()?.id;
  });
  /** Somebody else holds it. An admin only helps, so it does not matter to them. */
  protected readonly taken = computed(() => {
    const staff = this.ticket()?.staff;
    return !this.admin() && !!staff?.assigneeId && !staff.mine;
  });
  protected readonly canReply = computed(
    () =>
      this.ticket() !== null && this.ticket()!.status !== 'closed' && !this.taken() && !this.own(),
  );
  /** What the person was told last: a frequent question can be made of it. */
  protected readonly lastAnswer = computed(
    () =>
      this.ticket()
        ?.messages.filter((m) => m.fromStaff && !m.internal)
        .at(-1)?.text ?? '',
  );

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => void this.open(id));
    });
    // The person may write again while their ticket is open.
    const timer = setInterval(() => document.hidden || void this.refresh(), TICKET_POLL_MS);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      this.silence();
      this.putAside();
    });
    // Without them support still answers, only by hand.
    this.api.quickReplies().then(
      (all) => this.quickReplies.set(all),
      () => undefined,
    );
  }

  protected insert(id: string): void {
    const text = this.quickReplies().find((q) => q.id === id)?.text;
    if (text) {
      this.reply.update((now) => (now.trim() ? `${now.trimEnd()}\n\n${text}` : text));
      this.focus('#reply');
    }
  }

  protected async send(close: boolean): Promise<void> {
    const text = this.reply().trim();
    if (!text) {
      this.error.set('support.replyRequired');
      return;
    }
    const ticket = this.ticket()!;
    if ((await this.write((id) => this.tickets.reply(id, text), 'desk.sent')) && close) {
      await this.close(ticket);
    }
  }

  protected async close(ticket = this.ticket()!): Promise<void> {
    // Nobody closes a ticket over a message they have not seen.
    if (this.id() === ticket.id && (await this.refresh())) {
      return;
    }
    // The page says that it is closed: this conversation goes away.
    const closed = await this.run(ticket, (id) => this.tickets.close(id));
    if (closed && this.id() === ticket.id) {
      this.finished.emit();
    }
  }

  /** The answer of an admin to support, which the person does not see. */
  protected async note(): Promise<void> {
    const text = this.reply().trim();
    if (!text) {
      this.error.set('support.replyRequired');
      return;
    }
    await this.write((id) => this.api.note(id, text), 'desk.noted');
  }

  protected async toggle(panel: Panel): Promise<void> {
    this.panel.update((now) => (now === panel ? null : panel));
    if (this.panel() === 'hand' && !this.colleagues()) {
      try {
        this.colleagues.set(await this.api.colleagues());
      } catch (e) {
        this.error.set(supportErrorKey(e));
      }
    }
    if (this.panel()) {
      this.focus('.extra :is(select, textarea, input)');
    }
  }

  protected async handOver(to: string): Promise<void> {
    await this.fromPanel(
      (id) => this.api.handOver(id, to || null),
      to ? 'desk.handed' : 'desk.returned',
    );
  }

  protected async askAdmin(text: string): Promise<void> {
    if (!text.trim()) {
      this.error.set('support.replyRequired');
      return;
    }
    await this.fromPanel((id) => this.api.askAdmin(id, text.trim()), 'desk.asked');
  }

  protected markUrgent(urgent: boolean): Promise<boolean> {
    return this.run(this.ticket()!, (id) => this.api.markUrgent(id, urgent));
  }

  protected async saveQuestion(question: string, answer: string): Promise<void> {
    const body = {
      language: this.i18n.getActiveLang(),
      question: question.trim(),
      answer: answer.trim(),
    };
    if (this.isSaving()) {
      return;
    }
    const id = this.id();
    this.isSaving.set(true);
    try {
      await this.api.addQuestion(body);
      if (this.id() === id) {
        this.panel.set(null);
      }
      this.error.set(null);
      this.status.set('desk.questionSaved');
    } catch (e) {
      this.error.set(supportErrorKey(e));
    } finally {
      this.isSaving.set(false);
    }
  }

  protected async listen(message: string): Promise<void> {
    const id = this.id();
    try {
      const recording = await this.api.recording(id, message);
      if (this.id() === id) {
        this.silence();
        this.sound.set({ message, url: URL.createObjectURL(recording) });
      }
    } catch (e) {
      if (this.id() === id) {
        this.error.set(supportErrorKey(e));
      }
    }
  }

  private silence(): void {
    const sound = this.sound();
    if (sound) {
      URL.revokeObjectURL(sound.url);
      this.sound.set(null);
    }
  }

  /** The ticket as it is now. True when the person has written something new meanwhile. */
  private async refresh(): Promise<boolean> {
    const shown = this.ticket();
    if (!shown || this.pending().has(shown.id)) {
      return false;
    }
    const fresh = await this.tickets.get(shown.id).catch(() => null);
    if (!fresh || this.ticket() !== shown || this.pending().has(shown.id)) {
      return false;
    }
    const seen = new Set(shown.messages.map((m) => m.id));
    const isNew = fresh.messages.some((m) => !m.fromStaff && !seen.has(m.id));
    if (fresh.messages.length !== shown.messages.length || fresh.status !== shown.status) {
      this.ticket.set(fresh);
    }
    if (isNew) {
      this.status.set('desk.newMessage');
    }
    return isNew;
  }

  /** Kept at once: a reload or a session that has ended must not take the reply away. */
  protected setReply(text: string): void {
    this.reply.set(text);
    this.putAside();
  }

  private putAside(): void {
    if (this.opened) {
      this.unsent.keep(this.opened, this.reply());
    }
  }

  private async open(id: string): Promise<void> {
    this.putAside();
    this.opened = id;
    this.silence();
    this.ticket.set(null);
    this.person.set(null);
    this.panel.set(null);
    this.reply.set(this.unsent.of(id));
    this.status.set(null);
    this.error.set(null);
    this.missed.set(null);
    let ticket: SupportTicket;
    try {
      ticket = await this.tickets.get(id);
    } catch (e) {
      if (this.id() === id) {
        this.error.set(supportErrorKey(e));
      }
      return;
    }
    if (this.id() !== id) {
      return;
    }
    this.ticket.set(ticket);
    // The person came here to read what is asked, not to the button under it.
    this.focus('.talk h2');
    void this.api.person(ticket.ownerId).then(
      (p) => this.id() === id && this.person.set(p),
      () => this.id() === id && this.person.set('unknown'),
    );
    // Who opens a ticket that nobody has answers it; the others see that at once.
    if (
      this.box() === 'answer' &&
      ticket.status === 'open' &&
      !ticket.staff?.assigneeId &&
      !this.own()
    ) {
      await this.run(ticket, () => this.api.take(id));
    }
  }

  /** Sends what is in the field, which is empty after that. */
  private async write(call: Action, done: string): Promise<boolean> {
    const ticket = this.ticket()!;
    const text = this.reply();
    const sent = await this.run(ticket, call, done);
    if (sent && this.id() === ticket.id) {
      this.reply.set('');
    } else if (sent) {
      this.unsent.forget(ticket.id);
    } else if (this.id() !== ticket.id) {
      this.unsent.keep(ticket.id, text);
    }
    return sent;
  }

  /** Does what the small form asked for, and closes the form. */
  private async fromPanel(call: Action, done: string): Promise<void> {
    const ticket = this.ticket()!;
    if ((await this.run(ticket, call, done)) && this.id() === ticket.id) {
      this.panel.set(null);
    }
  }

  /** One action on a ticket at a time. Another ticket may be open when it ends. */
  private async run(
    { id, subject }: SupportTicket,
    call: Action,
    done: string | null = null,
  ): Promise<boolean> {
    if (this.pending().has(id)) {
      return false;
    }
    this.pending.update((now) => new Set(now).add(id));
    this.error.set(null);
    this.status.set(null);
    try {
      const ticket = await call(id);
      if (this.id() === id) {
        this.ticket.set(ticket);
        this.status.set(done);
      }
      this.changed.emit();
      return true;
    } catch (e) {
      if (this.id() === id) {
        this.error.set(supportErrorKey(e));
      } else {
        this.missed.set(subject);
      }
      return false;
    } finally {
      this.pending.update((now) => new Set([...now].filter((other) => other !== id)));
    }
  }
}
