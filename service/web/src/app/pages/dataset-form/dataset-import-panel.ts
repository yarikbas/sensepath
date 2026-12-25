import { Component, DestroyRef, OnInit, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import { ArchiveError, openArchive } from '../../core/catalog/dataset-archive';
import { DatasetImport, ImportResult } from '../../core/catalog/dataset-import';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { PhotoConsentPanel } from '../photo-consent/photo-consent';

/** A dataset or a personal item from a ZIP instead of the form (part of `/datasets/new`). */
@Component({
  selector: 'app-dataset-import',
  imports: [RouterLink, MatButtonModule, TranslocoPipe, PhotoConsentPanel],
  template: `
    <section aria-labelledby="import-title">
      <h2 id="import-title">{{ 'import.title' | transloco }}</h2>
      <p id="import-hint" class="intro">
        {{ (itemsOnly() ? 'import.hintPersonal' : 'import.hint') | transloco }}
      </p>
      @if (consented()) {
        <button
          mat-stroked-button
          type="button"
          class="import"
          aria-describedby="import-hint"
          [disabled]="busy()"
          disabledInteractive
          (click)="busy() || picker.click()"
        >
          {{ 'import.choose' | transloco }}
        </button>
        <input #picker type="file" hidden accept=".zip,application/zip" (change)="take(picker)" />
      } @else if (asking()) {
        <app-photo-consent (given)="agreed()" />
      } @else if (loaded()) {
        <button mat-stroked-button type="button" class="import" (click)="asking.set(true)">
          {{ 'import.choose' | transloco }}
        </button>
      }
      <p role="status" class="import-status">
        @if (status(); as s) {
          {{ s.key | transloco: s.params }}
        }
      </p>
      @if (error(); as e) {
        <p role="alert" class="error">{{ e | transloco }}</p>
      }
      @if (partial(); as result) {
        <ul class="failed">
          @for (photo of result.failed; track $index) {
            <li>{{ photo.name }}: {{ photo.reason | transloco }}</li>
          }
        </ul>
        <a mat-flat-button [routerLink]="['/datasets', result.dataset.id]">
          {{ 'import.open' | transloco: { name: result.dataset.name } }}
        </a>
      }
    </section>
  `,
  styles: `
    section {
      max-width: 40rem;
      margin-top: 2rem;
    }
    .error {
      color: var(--mat-sys-error);
    }
    .failed {
      max-height: 16rem;
      overflow: auto;
    }
  `,
})
export class DatasetImportPanel implements OnInit {
  private readonly api = inject(CatalogApi);
  private readonly importer = inject(DatasetImport);
  private readonly router = inject(Router);
  private readonly focus = injectFocusAfterRender();
  private readonly leaving = new AbortController();

  readonly itemsOnly = input.required<boolean>();

  protected readonly loaded = signal(false);
  protected readonly consented = signal(false);
  protected readonly asking = signal(false);
  protected readonly busy = signal(false);
  protected readonly status = signal<{ key: string; params?: Record<string, unknown> } | null>(
    null,
  );
  protected readonly error = signal<string | null>(null);
  protected readonly partial = signal<ImportResult | null>(null);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.leaving.abort());
  }

  async ngOnInit(): Promise<void> {
    try {
      this.consented.set((await this.api.photoConsent()) !== null);
    } catch {
      // Then it is asked for; giving it twice does no harm.
    }
    this.loaded.set(true);
  }

  protected agreed(): void {
    this.consented.set(true);
    this.status.set({ key: 'consent.saved' });
    this.focus('button.import');
  }

  protected async take(picker: HTMLInputElement): Promise<void> {
    const file = picker.files?.[0];
    // The same file can be chosen again after a failure.
    picker.value = '';
    if (!file) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.partial.set(null);
    this.status.set({ key: 'import.reading' });
    try {
      const archive = await openArchive(file);
      if (this.itemsOnly() && (archive.kind !== 'personal' || archive.classes.length !== 1)) {
        this.fail('import.errors.NotItem');
        return;
      }
      const kind = this.itemsOnly() ? 'personal' : 'training';
      const result = await this.importer.run(archive, kind, this.progress(), this.leaving.signal);
      if (this.leaving.signal.aborted) {
        return;
      }
      if (result.failed.length === 0) {
        await this.router.navigate(['/datasets', result.dataset.id]);
        return;
      }
      this.partial.set(result);
      this.status.set({
        key: 'import.partial',
        params: { added: result.added, failed: result.failed.length },
      });
    } catch (e) {
      this.fail(e instanceof ArchiveError ? `import.errors.${e.problem}` : catalogErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }

  /** A screen reader reads every change, so only each quarter is told. */
  private progress(): (done: number, total: number) => void {
    let said = -1;
    return (done, total) => {
      const quarter = Math.floor((done / total) * 4);
      if (quarter > said) {
        said = quarter;
        this.status.set({ key: 'import.progress', params: { done, total } });
      }
    };
  }

  private fail(key: string): void {
    this.status.set(null);
    this.error.set(key);
  }
}
