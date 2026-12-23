import { Component, OnInit, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import { LabelingState, LabelingTask } from '../../core/catalog/catalog.models';
import { SITE_HOST, isTeamOnly, submitProblem } from '../../core/catalog/labeling-tool';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { injectFocusAfterRender } from '../../core/ui/focus';

interface Message {
  key: string;
  params?: Record<string, unknown>;
}

/** Annotators: other people's datasets that wait for boxes, longest-waiting first (`/labeling`). */
@Component({
  selector: 'app-labeling-page',
  imports: [MatButtonModule, TranslocoPipe, LocalDatePipe],
  templateUrl: './labeling.page.html',
})
export class LabelingPage implements OnInit {
  private readonly api = inject(CatalogApi);
  private readonly siteHost = inject(SITE_HOST);
  private readonly focus = injectFocusAfterRender();

  protected readonly tasks = signal<LabelingTask[] | null>(null);
  /** By dataset id; empty for a task whose progress could not be read. */
  protected readonly states = signal<Record<string, LabelingState>>({});
  protected readonly error = signal<string | null>(null);
  protected readonly sent = signal<string | null>(null);
  protected readonly busy = signal<string | null>(null);
  protected readonly problems = signal<Record<string, Message>>({});

  async ngOnInit(): Promise<void> {
    try {
      const tasks = await this.api.labelingTasks();
      this.tasks.set(tasks);
      await Promise.all(tasks.map((t) => this.loadState(t.id)));
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    }
  }

  protected teamOnly(state: LabelingState): boolean {
    return isTeamOnly(state.url, this.siteHost);
  }

  protected async submit(task: LabelingTask): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(task.id);
    this.sent.set(null);
    this.problems.update(({ [task.id]: _, ...others }) => others);
    try {
      await this.api.submitLabeling(task.id);
      this.tasks.update((all) => all?.filter((t) => t.id !== task.id) ?? null);
      this.sent.set(task.name);
      // The task is gone together with the pressed button.
      this.focus('h1');
    } catch (e) {
      const { progress, ...message } = submitProblem(e);
      this.problems.update((all) => ({ ...all, [task.id]: message }));
      if (progress) {
        this.states.update((all) => ({ ...all, [task.id]: { ...all[task.id], ...progress } }));
      }
    } finally {
      this.busy.set(null);
    }
  }

  private async loadState(id: string): Promise<void> {
    try {
      const state = await this.api.getLabeling(id);
      this.states.update((all) => ({ ...all, [id]: state }));
    } catch {
      // The task stays in the list; only its link and progress are missing.
      this.problems.update((all) => ({ ...all, [id]: { key: 'labelingTasks.noProgress' } }));
    }
  }
}
