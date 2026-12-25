import { Component, DOCUMENT, Injectable, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { LinkPipe } from '../site-map/link.pipe';
import { Dictate } from '../dictation/dictate';
import { Answer, Assistant, Question } from './assistant';
import { TOPICS } from './questions';

const DIALOG_ID = 'assistant';
const HINT_ID = 'assistant-hint';

@Component({
  selector: 'app-assistant-dialog',
  imports: [
    LinkPipe,
    Dictate,
    MatButtonModule,
    MatDialogModule,
    NgTemplateOutlet,
    RouterLink,
    TranslocoPipe,
  ],
  templateUrl: './assistant-panel.html',
  styleUrl: './assistant-panel.scss',
})
export class AssistantDialog {
  private readonly assistant = inject(Assistant);
  private readonly i18n = inject(TranslocoService);
  private readonly document = inject(DOCUMENT);
  private readonly dialog = inject<MatDialogRef<AssistantDialog>>(MatDialogRef);

  protected readonly hintId = HINT_ID;
  protected readonly hint = this.assistant.hint();
  protected readonly pageQuestions = this.assistant.pageQuestions();
  /** Only what the current mode is for; the other questions are still answered when asked. */
  protected readonly topics = Object.entries(TOPICS)
    .map(([id, questions]) => ({
      title: `assistant.topics.${id}`,
      questions: Object.keys(questions)
        .map((q) => this.assistant.question(q))
        .filter((q) => !q.elsewhere),
    }))
    .filter((topic) => topic.questions.length > 0);

  protected readonly text = signal('');
  protected readonly reply = signal<(Answer & { title?: string }) | null>(null);
  protected readonly similar = signal<Question[]>([]);
  protected readonly checking = signal(false);
  /** The question of a list whose answer is open, as `list/id`: one question may be in two lists. */
  protected readonly opened = signal<string | null>(null);

  protected setText(event: Event): void {
    this.text.set((event.target as HTMLInputElement).value);
  }

  protected ask(event: Event): void {
    event.preventDefault();
    if (!this.text().trim()) {
      this.show({ answer: this.t('empty'), page: null });
      return;
    }
    const { answer, similar } = this.assistant.find(this.text());
    if (answer !== null) {
      this.show(this.assistant.question(answer));
    } else if (similar.length > 0) {
      this.show(
        { answer: this.t('similar', { count: similar.length }), page: null },
        similar.map((id) => this.assistant.question(id)),
      );
    } else {
      this.show({ ...this.assistant.question('support'), title: '', answer: this.t('unknown') });
    }
  }

  protected async tellNextStep(): Promise<void> {
    if (this.checking()) {
      return;
    }
    this.checking.set(true);
    this.show({ answer: this.t('checking'), page: null });
    const step = await this.assistant.nextStep();
    this.checking.set(false);
    this.show(step);
  }

  protected toggle(key: string): void {
    this.opened.update((opened) => (opened === key ? null : key));
  }

  /** On to another page: the focus goes to its content, not back to where the dialog was opened. */
  protected leave(): void {
    this.dialog.afterClosed().subscribe(() => {
      this.document.getElementById('main-content')?.focus();
    });
    this.dialog.close();
  }

  private show(reply: Answer & { title?: string }, similar: Question[] = []): void {
    this.reply.set(reply);
    this.similar.set(similar);
  }

  private t(key: string, params?: Record<string, unknown>): string {
    return this.i18n.translate(`assistant.${key}`, params);
  }
}

/** The assistant as a dialog over the page, so that the person comes back to where they were. */
@Injectable({ providedIn: 'root' })
export class AssistantPanel {
  private readonly dialogs = inject(MatDialog);

  open(): void {
    if (!this.dialogs.getDialogById(DIALOG_ID)) {
      this.dialogs.open(AssistantDialog, {
        id: DIALOG_ID,
        ariaDescribedBy: HINT_ID,
        autoFocus: 'input',
        width: '40rem',
        maxWidth: '95vw',
      });
    }
  }
}
