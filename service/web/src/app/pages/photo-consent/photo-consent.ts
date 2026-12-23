import { Component, inject, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';

/** What happens to photos and the button to agree; the catalog takes no photo before that. */
@Component({
  selector: 'app-photo-consent',
  imports: [MatButtonModule, TranslocoPipe],
  template: `
    <section class="consent" aria-labelledby="consent-title">
      <h3 id="consent-title">{{ 'consent.title' | transloco }}</h3>
      <p>{{ 'consent.intro' | transloco }}</p>
      <ul>
        <li>{{ 'consent.cleaning' | transloco }}</li>
        <li>{{ 'consent.whoSees' | transloco }}</li>
        <li>{{ 'consent.storage' | transloco }}</li>
        <li>{{ 'consent.others' | transloco }}</li>
      </ul>
      @if (error(); as e) {
        <p role="alert" class="error">{{ e | transloco }}</p>
      }
      <button
        mat-flat-button
        type="button"
        class="give-consent"
        [disabled]="busy()"
        disabledInteractive
        (click)="agree()"
      >
        {{ 'consent.agree' | transloco }}
      </button>
    </section>
  `,
  styles: `
    .consent {
      max-width: 45rem;
      padding: 0 1rem 1rem;
      border: 1px solid var(--mat-sys-outline);
      border-radius: 0.75rem;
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

  protected async agree(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.error.set(null);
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
