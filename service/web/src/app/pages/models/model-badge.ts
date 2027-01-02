import { Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { TrainedModel } from '../../core/training/training.models';

/** In two words: taken down, released, may be released, or still too weak for that. */
@Component({
  selector: 'app-model-badge',
  imports: [TranslocoPipe],
  template: `
    <span
      class="badge"
      [class.ok]="state() === 'released'"
      [class.accent]="state() === 'good'"
      [class.warn]="state() === 'weak'"
      [class.bad]="state() === 'takenDown'"
    >
      {{ 'models.states.' + state() | transloco }}
    </span>
  `,
})
export class ModelBadge {
  readonly model = input.required<TrainedModel>();

  protected readonly state = computed(() => {
    const model = this.model();
    return model.takenDownReason
      ? 'takenDown'
      : model.published && model.sharedAt
        ? 'released'
        : model.goodEnough
          ? 'good'
          : 'weak';
  });
}
