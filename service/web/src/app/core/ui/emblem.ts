import { Component, input } from '@angular/core';
import { EMBLEMS, EmblemName } from './emblems';

/** The sign of a part of the site: a thick line and a yellow dot. Nothing is said about it. */
@Component({
  selector: 'app-emblem',
  host: { 'aria-hidden': 'true', 'data-unsaid': '' },
  template: `
    <svg viewBox="0 0 320 320">
      <!-- Drawn anew for another part of the site. -->
      @for (n of [name()]; track n) {
        <path [attr.d]="emblems[n].line" />
        <circle r="34" [attr.cx]="emblems[n].dot[0]" [attr.cy]="emblems[n].dot[1]" />
      }
    </svg>
  `,
  styles: `
    :host {
      display: grid;
      place-items: center;
      background: var(--site-side);
    }

    svg {
      display: block;
      width: var(--sign, 100%);
    }

    path {
      fill: none;
      stroke: var(--site-stroke);
      stroke-width: 34;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    circle {
      fill: var(--site-dot);
      transform-box: fill-box;
      transform-origin: center;
    }

    @media (prefers-reduced-motion: no-preference) {
      path {
        animation: fade 0.35s ease-out;
      }

      circle {
        animation: land 0.45s 0.1s cubic-bezier(0.3, 1.5, 0.5, 1) backwards;
      }
    }

    @keyframes fade {
      from {
        opacity: 0;
      }
    }

    @keyframes land {
      from {
        transform: scale(0);
      }
    }
  `,
})
export class Emblem {
  readonly name = input.required<EmblemName>();
  protected readonly emblems = EMBLEMS;
}
