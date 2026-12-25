import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { More, Paged } from '../../core/screens/more';
import { Part, Parts } from '../../core/screens/parts';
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
  imports: [RouterLink, MatButtonModule, More, Part, Parts, TranslocoPipe],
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

    @if (chosen() === null && own() === null && !error()) {
      <p>{{ 'common.loading' | transloco }}</p>
    }
    <app-parts>
      @if (chosen(); as c) {
        <section appPart="known" partTitle="items.known" aria-labelledby="known-title">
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
                    | transloco
                      : { device: other.device.name, name: device.nameOf(other.package, c) }
                }}
              </p>
            }
            @for (l of c.late; track l.device.id) {
              <p class="late">
                {{
                  (l.refused ? 'items.refused' : 'items.late')
                    | transloco: { device: l.device.name }
                }}
              </p>
            }
            <!-- First, so that Enter pressed by habit removes nothing. -->
            @if (hasRemoved()) {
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
            }
            <a [matButton]="hasRemoved() ? 'outlined' : 'filled'" routerLink="/device/model/add">{{
              'pages.addItems' | transloco
            }}</a>
            <ul class="known">
              @for (key of known.shown(); track key) {
                <li>
                  <button
                    mat-stroked-button
                    type="button"
                    [disabled]="busy()"
                    disabledInteractive
                    [attr.aria-label]="'items.removeNamed' | transloco: { name: c.names.of(key) }"
                    (click)="remove(key)"
                  >
                    {{ c.names.of(key) }}
                    <small>{{ 'items.remove' | transloco }}</small>
                  </button>
                </li>
              }
            </ul>
            <app-more [list]="known" />
          } @else {
            <p>{{ 'items.noModel' | transloco }}</p>
          }
        </section>
      }

      @if (own(); as list) {
        <section appPart="own" partTitle="items.own" aria-labelledby="own-title">
          <h2 id="own-title">{{ 'items.own' | transloco }}</h2>
          <ul class="choices own">
            @for (item of mine.shown(); track item.id) {
              <li>
                <a
                  [routerLink]="['/datasets', item.id]"
                  [queryParams]="item.status === 'Ready' ? {} : { part: 'photos' }"
                  >{{ item.name }}</a
                >
                <p>
                  {{ (item.status === 'Ready' ? 'items.ownReady' : 'items.ownDraft') | transloco }}
                  @if (problems().get(item.id); as problem) {
                    {{ problem | transloco }}
                  }
                </p>
              </li>
            }
          </ul>
          <app-more [list]="mine" />
          @if (list.length === 0) {
            <p>{{ 'items.noOwn' | transloco }}</p>
          }
          <a mat-stroked-button class="add" routerLink="/device/model/add">{{
            'pages.addItems' | transloco
          }}</a>
        </section>
      }

      @if (chosen()?.model) {
        <section appPart="update" partTitle="items.updateTitle" aria-labelledby="update-title">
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
    </app-parts>
  `,
  styles: `
    .known {
      margin-top: 0.625rem;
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
  protected readonly known = new Paged(computed(() => this.chosen()?.active ?? []));
  protected readonly mine = new Paged(computed(() => this.own() ?? []));
  /** The device does not know about it yet, so updating it is the next step. */
  protected readonly hasRemoved = signal(false);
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
      this.hasRemoved.set(true);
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
