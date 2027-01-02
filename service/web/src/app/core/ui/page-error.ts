import { Component, computed, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { PageAgain } from './page-again';

/** Asking again brings nothing for what does not exist. */
const FINAL = ['common.notFound', 'starter.none'];

/**
 * What went wrong on the page. When the page could not even be opened, there is a way to try again, and it
 * tries by itself once the connection is back.
 */
@Component({
  selector: 'app-page-error',
  imports: [MatButtonModule, TranslocoPipe],
  template: `
    <p role="alert" class="error">{{ error() | transloco: params() }}</p>
    @if (canRetry()) {
      <button mat-flat-button type="button" class="retry" (click)="again.open()">
        {{ 'common.again' | transloco }}
      </button>
    }
  `,
  styles: '.error { color: var(--mat-sys-error); }',
  host: { '(window:online)': 'online()' },
})
export class PageError {
  protected readonly again = inject(PageAgain);

  readonly error = input.required<string>();
  /** There is something on the page that making it anew could take away. */
  readonly loaded = input(false);
  readonly params = input<Record<string, unknown>>();

  protected readonly canRetry = computed(() => !this.loaded() && !FINAL.includes(this.error()));

  protected online(): void {
    if (this.canRetry()) void this.again.open();
  }
}
