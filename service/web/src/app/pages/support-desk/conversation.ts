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

/** A small form under the reply. One is open at a time. */
type Panel = 'hand' | 'admin' | 'question';

/** One ticket for the team: the messages, the reply and what is known about the person. */
@Component({
  selector: 'app-conversation',
  imports: [RouterLink, MatButtonModule, TranslocoPipe, LocalDatePipe],
  templateUrl: './conversation.html',
  styleUrl: './conversation.scss',
})
export class Conversation {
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
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly status = signal<string | null>(null);
  /** The sound that is open: its message and an address for the player. */
  protected readonly sound = signal<{ message: string; url: string } | null>(null);

  protected readonly admin = computed(() => this.box() === 'admin');
  /** Somebody else holds it. An admin only helps, so it does not matter to them. */
  protected readonly taken = computed(() => {
    const staff = this.ticket()?.staff;
    return !this.admin() && !!staff?.assigneeId && !staff.mine;
  });
  protected readonly canReply = computed(
    () => this.ticket() !== null && this.ticket()!.status !== 'closed' && !this.taken(),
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
    inject(DestroyRef).onDestroy(() => this.silence());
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
    if (await this.run(() => this.tickets.reply(this.id(), text), 'desk.sent')) {
      this.reply.set('');
      if (close) {
        await this.close();
      }
    }
  }

  protected async close(): Promise<void> {
    if (await this.run(() => this.tickets.close(this.id()), 'desk.closed')) {
      this.finished.emit();
    }
  }

  /** The answer of an admin to support, which the person does not see. */
  protected async note(): Promise<void> {
    const text = this.reply().trim();
    if (!text) {
      this.error.set('support.replyRequired');
    } else if (await this.run(() => this.api.note(this.id(), text), 'desk.noted')) {
      this.reply.set('');
    }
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
    if (
      await this.run(
        () => this.api.handOver(this.id(), to || null),
        to ? 'desk.handed' : 'desk.returned',
      )
    ) {
      this.panel.set(null);
    }
  }

  protected async askAdmin(text: string): Promise<void> {
    if (!text.trim()) {
      this.error.set('support.replyRequired');
    } else if (await this.run(() => this.api.askAdmin(this.id(), text.trim()), 'desk.asked')) {
      this.panel.set(null);
    }
  }

  protected markUrgent(urgent: boolean): Promise<boolean> {
    return this.run(() => this.api.markUrgent(this.id(), urgent));
  }

  protected async saveQuestion(question: string, answer: string): Promise<void> {
    const body = {
      language: this.i18n.getActiveLang(),
      question: question.trim(),
      answer: answer.trim(),
    };
    try {
      await this.api.addQuestion(body);
      this.panel.set(null);
      this.error.set(null);
      this.status.set('desk.questionSaved');
    } catch (e) {
      this.error.set(supportErrorKey(e));
    }
  }

  protected async listen(message: string): Promise<void> {
    try {
      const url = URL.createObjectURL(await this.api.recording(this.id(), message));
      this.silence();
      this.sound.set({ message, url });
    } catch (e) {
      this.error.set(supportErrorKey(e));
    }
  }

  private silence(): void {
    const sound = this.sound();
    if (sound) {
      URL.revokeObjectURL(sound.url);
      this.sound.set(null);
    }
  }

  private async open(id: string): Promise<void> {
    this.silence();
    this.ticket.set(null);
    this.person.set(null);
    this.panel.set(null);
    this.reply.set('');
    this.status.set(null);
    if (!(await this.run(() => this.tickets.get(id), null, false)) || this.id() !== id) {
      return;
    }
    const ticket = this.ticket()!;
    void this.api.person(ticket.ownerId).then(
      (p) => this.id() === id && this.person.set(p),
      () => this.id() === id && this.person.set('unknown'),
    );
    // Who opens a ticket that nobody has answers it; the others see that at once.
    if (this.box() === 'answer' && ticket.status === 'open' && !ticket.staff?.assigneeId) {
      await this.run(() => this.api.take(id));
    }
  }

  private async run(
    call: () => Promise<SupportTicket>,
    done: string | null = null,
    changes = true,
  ): Promise<boolean> {
    if (this.busy()) {
      return false;
    }
    const id = this.id();
    this.busy.set(true);
    this.error.set(null);
    this.status.set(null);
    try {
      const ticket = await call();
      if (this.id() === id) {
        this.ticket.set(ticket);
        this.status.set(done);
      }
      if (changes) {
        this.changed.emit();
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
