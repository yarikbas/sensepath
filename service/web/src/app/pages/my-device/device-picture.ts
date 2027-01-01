import { Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { LoadState } from '../../core/devices/loaded';

const STAGES = ['ready', 'waiting', 'working'] as const;
/** The stage a configuration has come to; with another state there is no way to show. */
const REACHED: Partial<Record<LoadState, number>> = { preparing: 0, waiting: 1, working: 2 };

/**
 * The device on a belt and, below it, how far its configuration has got. Only for the eye: the
 * sentence under it says the same.
 */
@Component({
  selector: 'app-device-picture',
  imports: [TranslocoPipe],
  host: { 'aria-hidden': 'true', 'data-unsaid': '' },
  template: `
    <svg viewBox="0 0 640 120">
      <path class="belt" d="M0 60H640" />
      <rect class="body" x="216" y="12" width="208" height="96" rx="34" />
      <path class="shine" d="M250 21H390" />
      <circle class="glass" cx="320" cy="60" r="27" />
      <circle class="lens" cx="320" cy="60" r="14" />
      <circle class="glint" cx="314" cy="54" r="3.5" />
      <circle class="glass" cx="259" cy="60" r="11" />
      <circle class="glass" cx="381" cy="60" r="11" />
      <circle class="light" cx="399" cy="34" r="4.5" />
    </svg>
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
    svg {
      display: block;
      width: 100%;
      height: auto;
      max-height: 9rem;
    }

    .belt {
      stroke: var(--mat-sys-surface-container-highest);
      stroke-width: 44;
    }

    .body {
      fill: var(--site-device);
    }

    .shine {
      stroke: #fff;
      stroke-width: 2;
      stroke-linecap: round;
      opacity: 0.16;
    }

    .glass {
      fill: #101a13;
      stroke: #fff;
      stroke-opacity: 0.18;
      stroke-width: 2;
    }

    .lens {
      fill: #27402f;
    }

    .glint {
      fill: #fff;
      opacity: 0.75;
    }

    .light {
      fill: var(--site-dot);
    }

    ol {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      margin: 1.25rem 0 0;
      padding: 0;
      list-style: none;
      font-size: 1rem;
      font-weight: 600;
      text-align: center;
    }

    li {
      position: relative;
      margin: 0 !important;
      padding-top: 2.125rem;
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
      left: calc(50% - 0.625rem);
      width: 1.25rem;
      height: 1.25rem;
      border: 2px solid var(--mat-sys-outline);
      border-radius: 50%;
      background: var(--mat-sys-surface);
    }

    li + li::after {
      top: 0.8125rem;
      right: 50%;
      width: 100%;
      height: 2px;
      background: var(--mat-sys-outline);
    }

    .passed,
    .now {
      color: inherit;
    }

    li.passed::before {
      border-color: var(--mat-sys-primary);
      background: var(--mat-sys-primary);
    }

    li.now::before {
      top: 0;
      left: calc(50% - 0.875rem);
      width: 1.75rem;
      height: 1.75rem;
      border: 5px solid var(--site-ring);
      background: var(--site-dot) padding-box;
    }

    :is(li.passed, li.now) + :is(li.passed, li.now)::after {
      top: 0.75rem;
      height: 4px;
      background: var(--mat-sys-primary);
    }
  `,
})
export class DevicePicture {
  readonly state = input<LoadState>('empty');
  protected readonly stages = STAGES;
  protected readonly reached = computed(() => REACHED[this.state()]);
}
