import { Component, inject, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';

/** Asks once, before the first photo: yes, no or more about it. The catalog takes no photo before that. */
@Component({
  selector: 'app-photo-consent',
  imports: [MatButtonModule, TranslocoPipe],
  template: `
    <section class="consent" aria-labelledby="consent-title">
      <h2 id="consent-title">{{ 'consent.title' | transloco }}</h2>
      <p>{{ 'consent.short' | transloco }}</p>
      @if (error(); as e) {
        <p role="alert" class="error">{{ e | transloco }}</p>
      }
      <p role="status" class="refused">
        @if (refused()) {
          {{ 'consent.refused' | transloco }}
        }
      </p>
      <button
        mat-flat-button
        type="button"
        class="give-consent"
        [disabled]="busy()"
        disabledInteractive
        (click)="agree()"
      >
        {{ 'consent.yes' | transloco }}
      </button>
      <button mat-stroked-button type="button" class="refuse" (click)="refused.set(true)">
        {{ 'consent.no' | transloco }}
      </button>
      <button
        mat-stroked-button
        type="button"
        class="details"
        [attr.aria-expanded]="isOpen()"
        (click)="isOpen.set(!isOpen())"
      >
        {{ 'consent.more' | transloco }}
      </button>
      <div role="status">
        @if (isOpen()) {
          <ul>
            <li>{{ 'consent.cleaning' | transloco }}</li>
            <li>{{ 'consent.whoSees' | transloco }}</li>
            <li>{{ 'consent.storage' | transloco }}</li>
            <li>{{ 'consent.others' | transloco }}</li>
          </ul>
        }
      </div>
    </section>
  `,
  styles: `
    .consent {
      max-width: 45rem;
    }
    .consent button + button {
      margin-inline-start: 0.5rem;
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class PhotoConsentPanel {
  private readonly api = inject(CatalogApi);

  /** When the person agreed. */
  readonly given = output<string | null>();

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly refused = signal(false);
  protected readonly isOpen = signal(false);

  protected async agree(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.error.set(null);
    this.refused.set(false);
    this.busy.set(true);
    try {
      this.given.emit(await this.api.givePhotoConsent());
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }
}
