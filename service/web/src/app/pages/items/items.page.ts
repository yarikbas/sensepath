import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import { DatasetSummary } from '../../core/catalog/catalog.models';
import { Behind, behind } from '../../core/devices/behind';
import { ChosenModel, DeviceModel } from '../../core/devices/device-model';
import { DevicesApi } from '../../core/devices/devices-api';
import { devicesErrorKey } from '../../core/devices/devices-errors';
import { PersonalItem } from '../../core/devices/devices.models';
import { kindFit } from '../../core/devices/own-items';
import { injectFocusAfterRender } from '../../core/ui/focus';

const PAGE = 100;

/** Everything the device recognises now (`/device/model/items`): what the model knows and the person's own items. */
@Component({
  selector: 'app-items-page',
  imports: [RouterLink, MatButtonModule, TranslocoPipe],
  template: `
    <h1>{{ 'items.title' | transloco }}</h1>
    @if (error(); as e) {
      <p role="alert" class="error">{{ e | transloco }}</p>
    }
    <p role="status" tabindex="-1">
      @if (status(); as s) {
        {{ s.key | transloco: { name: s.name } }}
      }
    </p>

    @if (chosen(); as c) {
      <section aria-labelledby="known-title">
        <h2 id="known-title">{{ 'items.known' | transloco }}</h2>
        @if (c.model; as m) {
          <p>
            {{ 'items.state.' + c.state | transloco: { name: device.title(m, c) } }}
            {{ 'items.knownCount' | transloco: { count: c.active.length } }}
          </p>
          @for (other of c.elsewhere; track other.device.id) {
            <p>
              {{
                'items.reported'
                  | transloco: { device: other.device.name, name: device.nameOf(other.package, c) }
              }}
            </p>
          }
          @for (l of c.late; track l.device.id) {
            <p class="late">
              {{
                (l.refused ? 'items.refused' : 'items.late') | transloco: { device: l.device.name }
              }}
            </p>
          }
          <ul class="known">
            @for (key of c.active; track key) {
              <li>
                <span>{{ c.names.of(key) }}</span>
                <button
                  mat-button
                  type="button"
                  [disabled]="busy()"
                  disabledInteractive
                  [attr.aria-label]="'items.removeNamed' | transloco: { name: c.names.of(key) }"
                  (click)="remove(key)"
                >
                  {{ 'items.remove' | transloco }}
                </button>
              </li>
            }
          </ul>
        } @else {
          <p>{{ 'items.noModel' | transloco }}</p>
        }
      </section>
    } @else if (!error()) {
      <p>{{ 'common.loading' | transloco }}</p>
    }

    @if (own(); as list) {
      <section aria-labelledby="own-title">
        <h2 id="own-title">{{ 'items.own' | transloco }}</h2>
        <ul class="own">
          @for (item of list; track item.id) {
            <li>
              <a [routerLink]="['/datasets', item.id]">{{ item.name }}</a>,
              {{ (item.status === 'Ready' ? 'items.ownReady' : 'items.ownDraft') | transloco }}
              @if (problems().get(item.id); as problem) {
                {{ problem | transloco }}
              }
            </li>
          }
        </ul>
        @if (list.length === 0) {
          <p>{{ 'items.noOwn' | transloco }}</p>
        }
        <a routerLink="/device/model/add">{{ 'pages.addItems' | transloco }}</a>
      </section>
    }

    @if (chosen()?.model) {
      <section aria-labelledby="update-title">
        <h2 id="update-title">{{ 'items.updateTitle' | transloco }}</h2>
        <p>{{ 'items.updateHint' | transloco }}</p>
        @if (missing(); as m) {
          @if (m.items.length > 0 || m.settings) {
            <p class="behind">
              {{ 'items.behind' | transloco: { what: whatIsMissing(m) } }}
            </p>
          }
          @if (m.model) {
            <p class="newer">
              {{ 'items.newer' | transloco }}
              <a routerLink="/device/community">{{ 'pages.community' | transloco }}</a>
            </p>
          }
        }
        <button
          mat-flat-button
          type="button"
          class="update"
          [disabled]="busy()"
          disabledInteractive
          (click)="update()"
        >
          {{ 'items.update' | transloco }}
        </button>
      </section>
    }
  `,
  styles: `
    .known {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
      gap: 0 1.5rem;
      padding: 0;
      list-style: none;
    }
    .known li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .own li {
      margin: 0.5rem 0;
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class ItemsPage implements OnInit {
  protected readonly device = inject(DeviceModel);
  private readonly devices = inject(DevicesApi);
  private readonly catalog = inject(CatalogApi);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);
  private readonly focus = injectFocusAfterRender();

  protected readonly chosen = signal<ChosenModel | null>(null);
  protected readonly own = signal<DatasetSummary[] | null>(null);
  private readonly kinds = signal<readonly PersonalItem[]>([]);
  /** Why the device will not name a ready item, by its id. */
  protected readonly problems = computed(() => {
    const chosen = this.chosen();
    return new Map(
      this.kinds().flatMap(({ id, classKey }) => {
        const fit = chosen && kindFit(classKey, chosen);
        return fit && fit !== 'known'
          ? [[id, fit === 'muted' ? 'items.ownMuted' : 'items.ownUnknown'] as const]
          : [];
      }),
    );
  });
  /** What the device cannot know before the next package. */
  protected readonly missing = computed(() => {
    const chosen = this.chosen();
    return chosen && behind(chosen, this.kinds());
  });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly status = signal<{ key: string; name: string } | null>(null);

  /** One service may be down while the other works: then its half of the page is still useful. */
  async ngOnInit(): Promise<void> {
    await Promise.all([
      this.device.load().then(
        (chosen) => this.chosen.set(chosen),
        (e) => this.error.set(devicesErrorKey(e)),
      ),
      this.catalog.listDatasets({ kind: 'personal', pageSize: PAGE }).then(
        ({ items }) => this.own.set(items),
        (e) => this.error.set(catalogErrorKey(e)),
      ),
      this.devices.personalItems().then(
        (kinds) => this.kinds.set(kinds),
        () => undefined, // the page only says less
      ),
    ]);
  }

  protected whatIsMissing({ items, settings }: Behind): string {
    const names = items.map((i) => i.name);
    return [...names, ...(settings ? [this.i18n.translate('items.settings')] : [])].join(', ');
  }

  protected async remove(key: string): Promise<void> {
    const chosen = this.chosen()!;
    const name = chosen.names.of(key);
    if (chosen.active.length === 1) {
      this.status.set({ key: 'items.lastOne', name });
      return;
    }
    await this.run(async () => {
      const left = chosen.active.filter((k) => k !== key);
      this.chosen.set(await this.device.callOut(chosen, left));
      this.status.set({ key: 'items.removed', name });
      // The pressed button is gone.
      this.focus('[role="status"]');
    });
  }

  /** The next page tells how the package is being built. */
  protected async update(): Promise<void> {
    await this.run(async () => {
      const chosen = this.chosen()!;
      await this.device.install(chosen, chosen.model!);
      await this.router.navigateByUrl('/packages');
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.status.set(null);
    try {
      await action();
    } catch (e) {
      this.error.set(devicesErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }
}
