import { Component, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { ChosenModel, DeviceModel } from '../../core/devices/device-model';
import { devicesErrorKey } from '../../core/devices/devices-errors';
import { PublishedModel } from '../../core/devices/devices.models';

/** More names than this are not remembered by ear. */
const MOST_NAMES = 7;

/** Models a person can put on their device (`/device/community`): the ready-made one and those people share. */
@Component({
  selector: 'app-community-page',
  imports: [RouterLink, MatButtonModule, TranslocoPipe],
  template: `
    <h1>{{ 'pages.community' | transloco }}</h1>
    <p>{{ 'community.intro' | transloco }}</p>
    @if (error(); as e) {
      <p role="alert" class="error">{{ e | transloco }}</p>
    }
    @if (chosen(); as c) {
      @for (m of c.models; track m.id) {
        <section [attr.aria-labelledby]="'model-' + m.id">
          <h2 [id]="'model-' + m.id">{{ title(m) }}</h2>
          <p>
            {{ 'community.items' | transloco: { names: items(m) } }}
            {{ 'community.quality' | transloco: { map: percent(m.map50) } }}
          </p>
          @if (c.installed && m.id === c.model?.id) {
            <p class="current">{{ 'community.yours' | transloco }}</p>
            <a routerLink="/device/model">{{ 'pages.model' | transloco }}</a>
          } @else {
            <button
              mat-stroked-button
              type="button"
              class="install"
              [disabled]="busy()"
              disabledInteractive
              [attr.aria-label]="'community.installNamed' | transloco: { name: title(m) }"
              (click)="install(m)"
            >
              {{ 'community.install' | transloco }}
            </button>
          }
        </section>
      } @empty {
        <p class="empty">{{ 'community.none' | transloco }}</p>
      }
    } @else if (!error()) {
      <p>{{ 'common.loading' | transloco }}</p>
    }
  `,
  styles: `
    .current {
      font-weight: 600;
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class CommunityPage implements OnInit {
  private readonly device = inject(DeviceModel);
  private readonly router = inject(Router);

  protected readonly chosen = signal<ChosenModel | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.chosen.set(await this.device.load());
    } catch (e) {
      this.error.set(devicesErrorKey(e));
    }
  }

  protected title(model: PublishedModel): string {
    return this.device.title(model, this.chosen()!.names);
  }

  protected percent(value: number): number {
    return Math.round(value * 100);
  }

  protected items(model: PublishedModel): string {
    return this.device.itemsOf(model, this.chosen()!.names, MOST_NAMES);
  }

  /** The next page tells how the package is being built. */
  protected async install(model: PublishedModel): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.device.install(this.chosen()!, model);
      await this.router.navigateByUrl('/packages');
    } catch (e) {
      this.error.set(devicesErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }
}
