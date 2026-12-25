import { Component, ElementRef, input, output, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { Dictate } from '../../core/dictation/dictate';
import { MAX_NAME } from '../../core/things/things';

/** Asks for the name of a thing; the page looks for it. */
@Component({
  selector: 'app-thing-search',
  imports: [Dictate, MatButtonModule, TranslocoPipe],
  template: `
    <form (submit)="submit($event)" novalidate>
      <div class="field">
        <label for="thing">{{ label() | transloco }}</label>
        <input #field id="thing" type="text" autocomplete="off" [maxLength]="most" />
        <app-dictate [for]="field" />
      </div>
      <button mat-flat-button type="submit">{{ button() | transloco }}</button>
    </form>
  `,
})
export class ThingSearch {
  readonly label = input.required<string>();
  readonly button = input.required<string>();
  /** Never empty. */
  readonly asked = output<string>();

  protected readonly most = MAX_NAME;
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  /** The next thing is asked about at once. */
  clear(): void {
    this.field().nativeElement.value = '';
  }

  protected submit(event: Event): void {
    event.preventDefault();
    const { nativeElement: field } = this.field();
    const said = field.value.trim();
    if (said) {
      this.asked.emit(said);
    } else {
      field.focus();
    }
  }
}
