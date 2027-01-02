import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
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
  MIN_PRECISION,
  MIN_RECALL,
  ModelEvaluation,
  ModelPurpose,
  PURPOSES,
  TrainedModel,
} from '../../core/training/training.models';
import { Confirm } from '../../core/ui/confirm';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { ModelBadge } from '../models/model-badge';
import { QualityMeter } from '../quality/quality-meter';
import { QualityWords } from '../quality/quality-words';
import { PageError } from '../../core/ui/page-error';

/**
 * One trained model (`/models/:id`): how good it is, first in words and then in every number, and what its
 * owner decides about it.
 */
@Component({
  selector: 'app-model-page',
  imports: [
    PageError,
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
    LocalDatePipe,
    QualityWords,
    ModelBadge,
    RouterLink,
    QualityMeter,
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
  protected readonly minPrecision = MIN_PRECISION;
  protected readonly minRecall = MIN_RECALL;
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

  /** In the hands of other people now. */
  protected readonly released = computed(() => !!this.model()?.sharedAt && this.model()!.published);

  /** The two numbers that decide whether the model may be released. */
  protected readonly scores = computed(() => {
    const metrics = this.model()?.metrics;
    return metrics
      ? [
          { key: 'precision', value: metrics.precision, min: MIN_PRECISION },
          { key: 'recall', value: metrics.recall, min: MIN_RECALL },
        ]
      : [];
  });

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
      const { model, evaluation } = await this.api.model(this.id());
      this.names.set(await this.classNames.load({ own: model.mine }));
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

  /** Also changes the signature of a model that is released already. */
  protected share(): Promise<void> {
    return this.change('model.sharedNow', () => this.api.share(this.id(), this.author.trim()));
  }

  protected async unshare(model: TrainedModel): Promise<void> {
    if (await this.sure(model)) {
      await this.change('model.unsharedNow', () => this.api.unshare(this.id()));
    }
  }

  private sure(model: TrainedModel): Promise<boolean> {
    return this.confirm.ask({
      title: 'models.confirmUnpublish',
      text: 'models.confirmUnpublishText',
      action: 'models.unpublish',
      danger: 'stops',
      params: { name: model.name, version: model.version },
    });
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
