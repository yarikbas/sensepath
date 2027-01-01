import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import { CheckSummary } from '../../core/catalog/catalog.models';
import { PageError } from '../../core/ui/page-error';

/** How often to ask for new photos while there are none. */
const ASK_AGAIN_MS = 30_000;

/** Where an annotator starts (`/labeling`): check photos, or look at what is checked already. */
@Component({
  selector: 'app-labeling-page',
  imports: [PageError, RouterLink, MatIconModule, TranslocoPipe],
  templateUrl: './labeling.page.html',
  styleUrl: './labeling.page.scss',
})
export class LabelingPage implements OnInit {
  private readonly api = inject(CatalogApi);
  private readonly destroyed = inject(DestroyRef);

  protected readonly summary = signal<CheckSummary | null>(null);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    // The page promises that the button appears by itself as soon as there is something to check.
    const asking = setInterval(() => {
      if (this.summary()?.waiting === 0) {
        void this.refresh();
      }
    }, ASK_AGAIN_MS);
    this.destroyed.onDestroy(() => clearInterval(asking));
    try {
      this.summary.set(await this.api.checkSummary());
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    }
  }

  private async refresh(): Promise<void> {
    try {
      this.summary.set(await this.api.checkSummary());
    } catch {
      // What is shown is still true as far as we know; the next time may work.
    }
  }
}
