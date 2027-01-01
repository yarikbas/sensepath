import {
  Component,
  ElementRef,
  OnInit,
  computed,
  inject,
  effect,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { Dictate } from '../../core/dictation/dictate';
import { SpokenNote } from '../../core/dictation/spoken-note';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { More, Paged } from '../../core/screens/more';
import { Overview, Part, Parts } from '../../core/screens/parts';
import { SupportApi } from '../../core/support/support-api';
import { supportErrorKey } from '../../core/support/support-errors';
import { Unsent } from '../../core/support/unsent';
import {
  FrequentQuestion,
  MAX_SUBJECT,
  MAX_TEXT,
  SupportTicket,
  TicketSummary,
} from '../../core/support/support.models';
import { Flash } from '../../core/ui/flash';
import { Icon } from '../../core/ui/icon';
import { MayHaveUnsaved } from '../../core/ui/unsaved';
import { TICKET_ICONS } from './icons';
import { KeepVoice, sendVoice } from './keep-voice';
import { subjectOf } from './subject';
import { PageError } from '../../core/ui/page-error';

/** A request that has no ticket yet. */
const NEW = 'new';

/** Frequent questions, a new question to support and my earlier ones (`/support`). */
@Component({
  selector: 'app-support-page',
  imports: [
    PageError,
    Dictate,
    Icon,
    KeepVoice,
    LocalDatePipe,
    MatButtonModule,
    MatCheckboxModule,
    More,
    Overview,
    Part,
    Parts,
    RouterLink,
    TranslocoPipe,
  ],
  templateUrl: './support.page.html',
  styleUrls: ['./support.page.scss', './write.scss'],
  host: { '(window:beforeunload)': 'onClosing($event)' },
})
export class SupportPage implements OnInit, MayHaveUnsaved {
  private readonly api = inject(SupportApi);
  private readonly router = inject(Router);
  private readonly flash = inject(Flash);
  private readonly unsent = inject(Unsent);
  private readonly i18n = inject(TranslocoService);

  /** A person with a device is asked one thing at a time. */
  protected readonly simple = inject(AuthService).hasAnyRole(['user']);
  private readonly parts = viewChild.required(Parts);
  private readonly textField = viewChild<string, ElementRef<HTMLTextAreaElement>>('textField', {
    read: ElementRef,
  });
  protected readonly voice = new SpokenNote(computed(() => this.textField()?.nativeElement));

  protected readonly maxText = MAX_TEXT;
  protected readonly icons = TICKET_ICONS;
  protected readonly questions = signal<FrequentQuestion[]>([]);
  protected readonly asked = new Paged(this.questions);
  /** Why there are no questions to choose from. */
  protected readonly noQuestions = signal<string | null>(null);
  protected readonly tickets = signal<TicketSummary[] | null>(null);
  protected readonly mine = new Paged(computed(() => this.tickets() ?? []));
  protected readonly answered = computed(() => {
    const count = (this.tickets() ?? []).filter((t) => t.status === 'answered').length;
    return count > 0 ? this.i18n.translate('support.answers', { count }) : null;
  });
  /** The frequent question whose answer did not help. */
  protected readonly about = signal<string | null>(null);
  protected readonly text = signal(this.unsent.of(NEW));
  protected readonly urgent = signal(false);
  protected readonly sent = signal<SupportTicket | null>(null);
  /** The recording did not go with the words that were sent. */
  protected readonly isVoiceLost = signal(false);
  readonly unsavedText = 'unsaved.message';
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.i18n.langChanges$
      .pipe(takeUntilDestroyed())
      .subscribe((language) => void this.loadQuestions(language));
    // A new request from the list has nothing to do with that question.
    effect(() => {
      if (this.parts().now()?.id() !== 'new') {
        this.about.set(null);
      }
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      this.tickets.set(await this.api.mine());
    } catch (e) {
      this.error.set(supportErrorKey(e));
    }
  }

  /** The words come back with the page, the recording of them does not. */
  hasUnsaved(): boolean {
    return this.text().trim() !== '' && this.voice.recorded();
  }

  /** The browser then asks in its own words whether to close the tab. */
  protected onClosing(event: Event): void {
    if (this.text().trim()) {
      event.preventDefault();
    }
  }

  protected setText(text: string): void {
    this.text.set(text);
    this.unsent.keep(NEW, text);
    if (!text && this.voice.recorded()) {
      void this.voice.drop();
    }
  }

  protected askAbout(question: FrequentQuestion): void {
    this.about.set(question.question);
    this.parts().open('new');
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    const text = this.text().trim();
    if (!text) {
      this.error.set('support.required');
      this.textField()?.nativeElement.focus();
      return;
    }
    if (this.busy()) {
      return;
    }
    this.error.set(null);
    this.busy.set(true);
    const question = this.about();
    const subject = question
      ? this.i18n.translate('support.about', { question }).slice(0, MAX_SUBJECT)
      : subjectOf(text);
    try {
      const ticket = await this.api.open({ subject, text, urgent: this.urgent() });
      const isWhole = await sendVoice(this.api, this.voice, ticket);
      this.text.set('');
      this.unsent.forget(NEW);
      if (!this.simple) {
        if (!isWhole) {
          this.flash.show('support.voiceTooLong');
        }
        await this.router.navigate(['/support', ticket.id]);
        return;
      }
      this.isVoiceLost.set(!isWhole);
      this.sent.set(ticket);
      this.about.set(null);
      this.urgent.set(false);
      this.parts().open('sent');
      // It is sent already: a list that does not come must not make the person send it again.
      this.tickets.set(
        await this.api.mine().catch(() => [summaryOf(ticket), ...(this.tickets() ?? [])]),
      );
    } catch (e) {
      this.error.set(supportErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }

  private async loadQuestions(language: string): Promise<void> {
    try {
      const questions = await this.api.questions(language);
      this.questions.set(questions);
      this.noQuestions.set(questions.length === 0 ? 'support.noQuestions' : null);
    } catch {
      this.questions.set([]);
      this.noQuestions.set('support.questionsFailed');
    }
  }
}

function summaryOf(ticket: SupportTicket): TicketSummary {
  const { messages, ...rest } = ticket;
  return {
    ...rest,
    messageCount: messages.length,
    lastFromStaff: messages.at(-1)?.fromStaff ?? false,
  };
}
