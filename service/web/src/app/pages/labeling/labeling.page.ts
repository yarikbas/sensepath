import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import { CheckSummary } from '../../core/catalog/catalog.models';

/** Where an annotator starts (`/labeling`): check photos, or look at what is checked already. */
@Component({
  selector: 'app-labeling-page',
  imports: [RouterLink, MatIconModule, TranslocoPipe],
  templateUrl: './labeling.page.html',
  styleUrl: './labeling.page.scss',
})
export class LabelingPage implements OnInit {
  private readonly api = inject(CatalogApi);

  protected readonly summary = signal<CheckSummary | null>(null);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.summary.set(await this.api.checkSummary());
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    }
  }
}
