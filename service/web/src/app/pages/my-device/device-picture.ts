import { Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { LoadState } from '../../core/devices/loaded';

const STAGES = ['ready', 'waiting', 'working'] as const;
/** The stage a configuration has come to; with another state there is no way to show. */
const REACHED: Partial<Record<LoadState, number>> = { preparing: 0, waiting: 1, working: 2 };

/**
 * How far the configuration of the device has got: a thick line with the yellow dot where it is now.
 * Only for the eye: the sentence under it says the same.
 */
@Component({
  selector: 'app-device-picture',
  imports: [TranslocoPipe],
  host: { 'aria-hidden': 'true', 'data-unsaid': '' },
  template: `
    @if (reached() !== undefined) {
      <ol>
        @for (stage of stages; track stage) {
          <li [class.passed]="$index < reached()!" [class.now]="$index === reached()">
            {{ 'device.stage.' + stage | transloco }}
          </li>
        }
      </ol>
    }
  `,
  styles: `
    ol {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      margin: 0;
      padding: 0;
      list-style: none;
      font-size: 1rem;
      font-weight: 600;
      text-align: center;
    }

    li {
      position: relative;
      margin: 0 !important;
      padding-top: 2.75rem;
      line-height: 1.3;
      color: var(--mat-sys-on-surface-variant);
    }

    li::before,
    li + li::after {
      content: '';
      position: absolute;
      box-sizing: border-box;
    }

    li::before {
      z-index: 1;
      top: 0.25rem;
      left: calc(50% - 1rem);
      width: 2rem;
      height: 2rem;
      border-radius: 50%;
      background: var(--mat-sys-outline);
    }

    li + li::after {
      top: 0.875rem;
      right: 50%;
      width: 100%;
      height: 0.75rem;
      background: var(--mat-sys-outline);
    }

    .passed,
    .now {
      color: inherit;
    }

    li.passed::before,
    :is(li.passed, li.now) + :is(li.passed, li.now)::after {
      background: var(--mat-sys-primary);
    }

    li.now::before {
      top: 0;
      left: calc(50% - 1.25rem);
      width: 2.5rem;
      height: 2.5rem;
      background: var(--site-dot);
    }
  `,
})
export class DevicePicture {
  readonly state = input<LoadState>('empty');
  protected readonly stages = STAGES;
  protected readonly reached = computed(() => REACHED[this.state()]);
}
