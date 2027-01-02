import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import { Starter, StarterPhoto } from '../../core/catalog/catalog.models';
import { PageError } from '../../core/ui/page-error';

/** Helpers: the things that have photos already, and who took them (`/datasets/starter`). */
@Component({
  selector: 'app-starter-page',
  imports: [PageError, RouterLink, MatButtonModule, TranslocoPipe],
  templateUrl: './starter.page.html',
  styleUrl: './starter.page.scss',
})
export class StarterPage implements OnInit {
  private readonly api = inject(CatalogApi);

  protected readonly starter = signal<Starter | null>(null);
  protected readonly credits = signal<StarterPhoto[] | null>(null);
  protected readonly more = signal(false);
  private page = 0;
  protected readonly busy = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.starter.set(await this.api.starter());
    } catch (e) {
      const none = e instanceof HttpErrorResponse && e.status === 404;
      this.loadError.set(none ? 'starter.none' : catalogErrorKey(e));
    }
  }

  protected async showCredits(): Promise<void> {
    // The button stays focusable while it waits, so it still gets clicks.
    if (this.busy()) {
      return;
    }
    this.error.set(null);
    this.busy.set(true);
    try {
      const { items, total } = await this.api.starterPhotos(this.page + 1);
      this.page++;
      const shown = [...(this.credits() ?? []), ...items];
      this.credits.set(shown);
      this.more.set(items.length > 0 && shown.length < total);
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected shows(photo: StarterPhoto): string {
    const names = new Map(this.starter()?.classes.map((c) => [c.id, c.name]));
    return photo.classIds.map((id) => names.get(id) ?? '').join(', ');
  }
}
