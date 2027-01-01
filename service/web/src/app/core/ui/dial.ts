import { Component, computed, effect, input, linkedSignal, untracked } from '@angular/core';

const BARS = 9;

/**
 * How much a slider says now, seen from across the room: the number and bars that grow. Only for the
 * eye: those who listen hear it from the slider itself.
 */
@Component({
  selector: 'app-dial',
  host: { 'aria-hidden': 'true', 'data-unsaid': '' },
  template: `
    <b>{{ now() }}{{ unit() }}</b>
    @for (height of bars; track height; let i = $index) {
      <i [class.on]="i <= lit()" [style.height.%]="height" [style.--depth.%]="height"></i>
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: end;
      gap: 0.5rem;
      height: 9rem;
      margin-bottom: 1rem;
    }

    b {
      flex: none;
      min-width: 2.6ch;
      margin-inline-end: 0.5rem;
      font-size: 4.5rem;
      font-weight: 750;
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.04em;
      line-height: 0.8;
    }

    i {
      flex: 1;
      box-sizing: border-box;
      border: 2px solid var(--mat-sys-outline);
      border-radius: 8px;
    }

    .on {
      border-color: transparent;
      background: color-mix(in srgb, var(--mat-sys-primary) var(--depth), var(--site-gold));
    }

    @media (width < 45rem) {
      :host {
        gap: 0.3rem;
        height: 7rem;
      }

      b {
        font-size: 3rem;
      }
    }
  `,
})
export class Dial {
  /** The slider it belongs to. Its line is filled up to the same place. */
  readonly of = input.required<HTMLInputElement>();
  readonly value = input.required<number>();
  readonly min = input.required<number>();
  readonly max = input.required<number>();
  /** How many of the unit are in one of the value: 100 for a share shown in percents. */
  readonly times = input(1);
  readonly unit = input('');

  protected readonly bars = Array.from({ length: BARS }, (_, i) => 28 + 9 * i);
  /** While a finger drags the slider, its value is not yet that of the page. */
  private readonly dragged = linkedSignal(() => this.value());
  protected readonly now = computed(() => Number((this.dragged() * this.times()).toFixed(2)));
  private readonly part = computed(() => (this.dragged() - this.min()) / (this.max() - this.min()));
  protected readonly lit = computed(() => Math.round(this.part() * (BARS - 1)));

  constructor() {
    effect((onCleanup) => {
      const slider = this.of();
      const follow = () => this.dragged.set(Number(slider.value));
      slider.addEventListener('input', follow);
      onCleanup(() => slider.removeEventListener('input', follow));
    });
    effect(() => {
      const part = this.part();
      untracked(this.of).style.setProperty('--part', `${Math.round(part * 100)}%`);
    });
  }
}
