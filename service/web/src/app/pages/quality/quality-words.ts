import { Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { ClassNameList } from '../../core/catalog/class-names';
import { ItemCounts, plainQuality } from '../../core/training/model-quality';

/** How good a model is, in words: for those who choose a model and as the short answer for those who make one. */
@Component({
  selector: 'app-quality-words',
  imports: [TranslocoPipe],
  template: `
    @if (quality(); as q) {
      <p>
        @if (q.objects === 0) {
          {{ 'quality.unchecked' | transloco }}
        } @else {
          {{ 'quality.finds' | transloco: { count: q.finds } }}
          @if (q.right === null) {
            {{ 'quality.silent' | transloco }}
          } @else {
            {{ 'quality.right' | transloco: { count: q.right } }}
          }
          @if (q.best.length) {
            {{ 'quality.best' | transloco: { names: named(q.best) } }}
          }
          @if (q.weak.length) {
            {{ 'quality.weak' | transloco: { names: named(q.weak) } }}
          }
          @if (q.rough) {
            {{ 'quality.rough' | transloco: { objects: q.objects } }}
          }
        }
      </p>
    }
  `,
})
export class QualityWords {
  /** `null`: nobody counted. */
  readonly items = input.required<readonly ItemCounts[] | null>();
  readonly names = input.required<ClassNameList>();

  protected readonly quality = computed(() => plainQuality(this.items() ?? []));

  protected named(labels: readonly string[]): string {
    return labels.map((l) => this.names().of(l)).join(', ');
  }
}
