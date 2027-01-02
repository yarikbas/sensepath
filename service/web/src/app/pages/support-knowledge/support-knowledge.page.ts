import { NgTemplateOutlet } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { StaffSupportApi } from '../../core/support/staff-support-api';
import { SupportApi } from '../../core/support/support-api';
import { supportErrorKey } from '../../core/support/support-errors';
import { MAX_QUESTION, MAX_TEXT, MAX_TITLE } from '../../core/support/support.models';
import { Confirm } from '../../core/ui/confirm';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { PageError } from '../../core/ui/page-error';

export type Kind = 'questions' | 'replies';

/** A frequent question or a ready reply: both are a short line and a longer text. */
interface Entry {
  id: string;
  title: string;
  text: string;
}

/**
 * What the team keeps ready (`/support-queue/knowledge`): frequent questions, which everybody sees on
 * the page of support, and ready replies, which only the team puts into its messages.
 */
@Component({
  selector: 'app-support-knowledge-page',
  imports: [PageError, NgTemplateOutlet, MatButtonModule, TranslocoPipe],
  templateUrl: './support-knowledge.page.html',
  styleUrl: './support-knowledge.page.scss',
})
export class SupportKnowledgePage implements OnInit {
  private readonly staff = inject(StaffSupportApi);
  private readonly support = inject(SupportApi);
  private readonly i18n = inject(TranslocoService);
  private readonly confirm = inject(Confirm);
  private readonly focus = injectFocusAfterRender();

  protected readonly kinds: readonly Kind[] = ['questions', 'replies'];
  protected readonly kind = signal<Kind>('questions');
  protected readonly entries = signal<Entry[] | null>(null);
  /** The one that is being changed; an empty id for a new one. */
  protected readonly editing = signal<Entry | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly status = signal<string | null>(null);
  protected readonly maxTitle = computed(() =>
    this.kind() === 'questions' ? MAX_QUESTION : MAX_TITLE,
  );
  protected readonly maxText = MAX_TEXT;

  ngOnInit(): Promise<void> {
    return this.load();
  }

  protected show(kind: Kind): Promise<void> {
    this.kind.set(kind);
    this.entries.set(null);
    this.editing.set(null);
    this.status.set(null);
    this.error.set(null);
    return this.load();
  }

  protected edit(entry: Entry | null): void {
    this.status.set(null);
    this.editing.set(entry ?? { id: '', title: '', text: '' });
    this.focus('.edit input');
  }

  protected cancel(): void {
    this.editing.set(null);
    this.error.set(null);
  }

  protected async save({ id }: Entry, title: string, text: string): Promise<void> {
    const entry = { id, title: title.trim(), text: text.trim() };
    if (!entry.title || !entry.text) {
      this.error.set('knowledge.required');
      return;
    }
    await this.run('knowledge.saved', () =>
      this.kind() === 'questions' ? this.saveQuestion(entry) : this.saveReply(entry),
    );
  }

  protected async remove(entry: Entry): Promise<void> {
    const sure = await this.confirm.ask({
      title: 'knowledge.confirm',
      text: 'common.cannotUndo',
      action: 'knowledge.remove',
      danger: 'removes',
      params: { name: entry.title },
    });
    if (sure) {
      await this.run('knowledge.removed', () =>
        this.kind() === 'questions'
          ? this.staff.removeQuestion(entry.id)
          : this.staff.removeQuickReply(entry.id),
      );
    }
  }

  private saveQuestion({ id, title, text }: Entry): Promise<unknown> {
    const body = { language: this.i18n.getActiveLang(), question: title, answer: text };
    return id ? this.staff.changeQuestion({ id, ...body }) : this.staff.addQuestion(body);
  }

  private saveReply({ id, title, text }: Entry): Promise<unknown> {
    return id
      ? this.staff.changeQuickReply({ id, title, text })
      : this.staff.addQuickReply({ title, text });
  }

  private async run(done: string, call: () => Promise<unknown>): Promise<void> {
    this.error.set(null);
    this.status.set(null);
    try {
      await call();
      this.editing.set(null);
      await this.load();
      this.status.set(done);
      this.focus('.add');
    } catch (e) {
      this.error.set(supportErrorKey(e));
    }
  }

  private async load(): Promise<void> {
    const kind = this.kind();
    try {
      const entries =
        kind === 'questions'
          ? (await this.support.questions(this.i18n.getActiveLang())).map((q) => ({
              id: q.id,
              title: q.question,
              text: q.answer,
            }))
          : await this.staff.quickReplies();
      if (kind === this.kind()) {
        this.entries.set(entries);
      }
    } catch (e) {
      if (kind === this.kind()) {
        this.error.set(supportErrorKey(e));
      }
    }
  }
}
