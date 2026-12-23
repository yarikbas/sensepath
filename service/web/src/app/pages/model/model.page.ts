import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { ClassNameList, ClassNames } from '../../core/catalog/class-names';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { f1Of, share } from '../../core/training/model-quality';
import { TrainingApi } from '../../core/training/training-api';
import { trainingErrorKey } from '../../core/training/training-errors';
import {
  MAX_AUTHOR,
  MAX_MODEL_NAME,
  ModelEvaluation,
  ModelPurpose,
  PURPOSES,
  TrainedModel,
} from '../../core/training/training.models';
import { Confirm } from '../../core/ui/confirm';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { QualityWords } from '../quality/quality-words';

/**
 * One trained model (`/models/:id`): how good it is, first in words and then in every number, and what its
 * owner and an admin decide about it.
 */
@Component({
  selector: 'app-model-page',
  imports: [
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
    LocalDatePipe,
    QualityWords,
  ],
  templateUrl: './model.page.html',
  styleUrl: './model.page.scss',
})
export class ModelPage implements OnInit {
  private readonly api = inject(TrainingApi);
  private readonly auth = inject(AuthService);
  private readonly confirm = inject(Confirm);
  private readonly classNames = inject(ClassNames);
  private readonly focus = injectFocusAfterRender();

  readonly id = input.required<string>();

  protected readonly purposes = PURPOSES;
  protected readonly maxName = MAX_MODEL_NAME;
  protected readonly maxAuthor = MAX_AUTHOR;
  protected readonly isAdmin = this.auth.hasAnyRole(['admin']);
  protected readonly model = signal<TrainedModel | null>(null);
  protected readonly evaluation = signal<ModelEvaluation | null>(null);
  protected readonly names = signal(new ClassNameList());
  protected readonly error = signal<string | null>(null);
  /** What has just been done, for the live region. */
  protected readonly done = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected name = '';
  protected purpose: ModelPurpose = 'General';
  protected author = '';

  /** The weakest first: that is what the maker can work on. Things that were on no photo go last. */
  protected readonly items = computed(() =>
    (this.evaluation()?.classes ?? [])
      .map((c) => ({ ...c, name: this.names().of(c.label), f1: f1Of(c) }))
      .sort((a, b) => Number(a.objects === 0) - Number(b.objects === 0) || a.f1 - b.f1),
  );

  /** What to do for a better model: the weakest things that were really checked. */
  protected readonly advice = computed(() =>
    this.items()
      .filter((i) => i.objects > 0 && i.f1 < 0.6)
      .slice(0, 3)
      .map((i) => i.name)
      .join(', '),
  );

  protected readonly unchecked = computed(() =>
    this.items()
      .filter((i) => i.objects === 0)
      .map((i) => i.name)
      .join(', '),
  );

  protected readonly curve = computed(() => {
    const evaluation = this.evaluation();
    const objects = this.items().reduce((sum, i) => sum + i.objects, 0);
    return (evaluation?.curve ?? []).map((p) => ({
      threshold: p.threshold,
      precision: share(p.found, p.named),
      recall: share(p.found, objects),
      f1: f1Of({ ...p, objects }),
    }));
  });

  /** The certainty with the best F1; of equal ones the one nearest to what the device uses now. */
  protected readonly bestPoint = computed(() => {
    const speaksFrom = this.evaluation()?.threshold ?? 0;
    const distance = (threshold: number) => Math.abs(threshold - speaksFrom);
    return this.curve().reduce<ReturnType<typeof this.curve>[number] | null>(
      (best, p) =>
        !best ||
        p.f1 > best.f1 ||
        (p.f1 === best.f1 && distance(p.threshold) < distance(best.threshold))
          ? p
          : best,
      null,
    );
  });

  async ngOnInit(): Promise<void> {
    try {
      const [{ model, evaluation }, names] = await Promise.all([
        this.api.model(this.id()),
        this.classNames.load(),
      ]);
      this.names.set(names);
      this.evaluation.set(evaluation);
      this.show(model);
      const user = this.auth.user()?.displayName ?? '';
      this.author = model.author ?? (user.includes('@') ? '' : user.slice(0, MAX_AUTHOR));
      this.focus('h1');
    } catch (e) {
      this.error.set(trainingErrorKey(e));
    }
  }

  protected percent(value: number): number {
    return Math.round(value * 100);
  }

  protected rename(): Promise<void> {
    return this.change('model.renamed', () =>
      this.api.rename(this.id(), this.name.trim(), this.purpose),
    );
  }

  /** Also changes the signature of a model that is shared already. */
  protected share(): Promise<void> {
    return this.change('model.sharedNow', () => this.api.share(this.id(), this.author.trim()));
  }

  protected unshare(): Promise<void> {
    return this.change('model.unsharedNow', () => this.api.unshare(this.id()));
  }

  protected publish(): Promise<void> {
    return this.change('model.publishedNow', () => this.api.publish(this.id()));
  }

  protected async unpublish(model: TrainedModel): Promise<void> {
    const sure = await this.confirm.ask({
      title: 'models.confirmUnpublish',
      text: 'models.confirmUnpublishText',
      action: 'models.unpublish',
      params: { name: model.name, version: model.version },
    });
    if (sure) {
      await this.change('model.unpublishedNow', () => this.api.unpublish(model.id));
    }
  }

  private async change(done: string, call: () => Promise<TrainedModel>): Promise<void> {
    // The buttons stay focusable while they wait, so they still get clicks.
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.done.set(null);
    try {
      this.show(await call());
      this.done.set(done);
    } catch (e) {
      this.error.set(trainingErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }

  private show(model: TrainedModel): void {
    this.model.set(model);
    this.name = model.name;
    this.purpose = model.purpose;
  }
}
