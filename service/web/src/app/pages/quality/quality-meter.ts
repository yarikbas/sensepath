import { Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

/**
 * One measure of a model: its name, the number, a bar with a mark at the least that is needed and, in
 * words, whether that is enough. The bar is only for the eye.
 */
@Component({
  selector: 'app-quality-meter',
  imports: [TranslocoPipe],
  host: { '[class.low]': 'low()' },
  template: `
    <span class="name">{{ name() }}</span>
    <strong>{{ now() }}%</strong>
    <span class="track" aria-hidden="true">
      <span class="value" [style.width.%]="now()"></span>
      <span class="least" [style.left.%]="needed()"></span>
    </span>
    <span class="verdict">{{
      (low() ? 'quality.low' : 'quality.enough') | transloco: { min: needed() }
    }}</span>
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: 1fr auto;
      align-items: end;
      gap: 0.25rem 0.75rem;
    }

    strong {
      font-size: 1.5rem;
      font-variant-numeric: tabular-nums;
      line-height: 1.2;
    }

    .track,
    .verdict {
      grid-column: 1 / -1;
    }

    .track {
      position: relative;
      height: 10px;
      margin-block: 0.25rem;
      border-radius: 5px;
      background: var(--mat-sys-surface-container-highest);
    }

    .value {
      display: block;
      height: 100%;
      border-radius: inherit;
      background: var(--site-ok);
    }

    .least {
      position: absolute;
      top: -5px;
      bottom: -5px;
      width: 3px;
      border-radius: 2px;
      background: var(--mat-sys-on-surface);
    }

    .verdict {
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.9375rem;
    }

    :host(.low) {
      .value {
        background: var(--site-warn);
      }

      .verdict {
        color: var(--site-warn);
        font-weight: 600;
      }
    }
  `,
})
export class QualityMeter {
  readonly name = input.required<string>();
  /** Both from 0 to 1. */
  readonly value = input.required<number>();
  readonly least = input.required<number>();

  protected readonly now = computed(() => Math.round(this.value() * 100));
  protected readonly needed = computed(() => Math.round(this.least() * 100));
  protected readonly low = computed(() => this.value() < this.least());
}
