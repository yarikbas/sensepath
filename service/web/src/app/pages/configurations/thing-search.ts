import { Component, ElementRef, input, output, signal, viewChild } from '@angular/core';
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
        <input
          #field
          id="thing"
          type="text"
          autocomplete="off"
          [maxLength]="most"
          [attr.aria-invalid]="isEmpty() || null"
          [attr.aria-describedby]="isEmpty() ? 'thing-empty' : null"
          (input)="change()"
        />
        <app-dictate [for]="field" />
      </div>
      @if (isEmpty()) {
        <p id="thing-empty" role="alert" class="error">{{ 'things.nameIt' | transloco }}</p>
      }
      <button mat-flat-button type="submit">{{ button() | transloco }}</button>
    </form>
  `,
})
export class ThingSearch {
  readonly label = input.required<string>();
  readonly button = input.required<string>();
  /** Never empty. */
  readonly asked = output<string>();

  /** The name is being changed: what was said about the one before is no answer any more. */
  readonly changed = output<void>();

  protected readonly isEmpty = signal(false);
  protected readonly most = MAX_NAME;
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  /** The next thing is asked about at once. */
  clear(): void {
    this.field().nativeElement.value = '';
    this.isEmpty.set(false);
  }

  protected change(): void {
    this.isEmpty.set(false);
    this.changed.emit();
  }

  protected submit(event: Event): void {
    event.preventDefault();
    const { nativeElement: field } = this.field();
    const said = field.value.trim();
    this.isEmpty.set(!said);
    if (said) {
      this.asked.emit(said);
    } else {
      field.focus();
    }
  }
}
