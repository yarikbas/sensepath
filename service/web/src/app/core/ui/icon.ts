import { Component, computed, input } from '@angular/core';
import { ICONS, IconName } from './icons';

/** A drawing next to the words of a button. Those who listen miss nothing: the words say it all. */
@Component({
  selector: 'app-icon',
  host: { 'aria-hidden': 'true', '[class.removes]': "name() === 'remove'" },
  template: `<svg viewBox="0 0 24 24"><path [attr.d]="path()" /></svg>`,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }

    svg {
      width: 1.5rem;
      height: 1.5rem;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.75;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  protected readonly path = computed(() => ICONS[this.name()]);
}
