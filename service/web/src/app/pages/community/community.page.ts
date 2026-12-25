import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@jsverse/transloco';
import {
  ChosenModel,
  DeviceModel,
  ModelState,
  newestStarter,
} from '../../core/devices/device-model';
import { devicesErrorKey } from '../../core/devices/devices-errors';
import { PublishedModel } from '../../core/devices/devices.models';
import { ClassNameList } from '../../core/catalog/class-names';
import { PURPOSES } from '../../core/training/training.models';
import { QualityWords } from '../quality/quality-words';

/** More names than this are not remembered by ear. */
const MOST_NAMES = 7;
/** More models at once are too many to listen to. */
const AT_ONCE = 5;

/** Models a person can put on their device (`/device/community`): the ready-made one and those people share. */
@Component({
  selector: 'app-community-page',
  imports: [
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
    QualityWords,
  ],
  template: `
    <h1>{{ 'pages.community' | transloco }}</h1>
    <p>{{ 'community.intro' | transloco }}</p>
    <p>{{ 'community.honest' | transloco }}</p>
    @if (error(); as e) {
      <p role="alert" class="error">{{ e | transloco }}</p>
    }
    @if (chosen(); as c) {
      @if (purposes().length > 1) {
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>{{ 'purposes.label' | transloco }}</mat-label>
          <select matNativeControl #filter (change)="choose(filter.value)">
            <option value="">{{ 'purposes.any' | transloco }}</option>
            @for (p of purposes(); track p) {
              <option [value]="p">{{ 'purposes.' + p | transloco }}</option>
            }
          </select>
        </mat-form-field>
      }
      @for (m of shown(); track m.id) {
        <section [attr.aria-labelledby]="'model-' + m.id">
          <h2 [id]="'model-' + m.id">{{ title(m) }}</h2>
          <p>
            {{ 'purposes.for' | transloco: { purpose: 'purposes.' + m.purpose | transloco } }}
            @if (m.mine) {
              {{ 'community.mine' | transloco }}
            } @else if (m.author) {
              {{ 'model.author' | transloco: { author: m.author } }}
            }
            {{ 'community.items' | transloco: { names: items(m) } }}
          </p>
          <app-quality-words [items]="m.quality?.items ?? null" [names]="names(m)" />
          @if (m.purpose === 'Yard') {
            <p>{{ 'community.yard' | transloco }}</p>
          }
          @if (stateOf(m); as state) {
            <p class="state">{{ 'community.state.' + state | transloco }}</p>
          }
          @for (other of c.elsewhere; track other.device.id) {
            @if (other.package.modelId === m.id) {
              <p>{{ 'community.reported' | transloco: { device: other.device.name } }}</p>
            }
          }
          @switch (stateOf(m)) {
            @case ('installed') {
              <a routerLink="/device/model">{{ 'pages.model' | transloco }}</a>
            }
            @case ('building') {
              <a routerLink="/packages">{{ 'pages.packages' | transloco }}</a>
            }
            @case ('ready') {
              <a routerLink="/packages">{{ 'pages.packages' | transloco }}</a>
            }
            @default {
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
          }
        </section>
      } @empty {
        <p class="empty">{{ 'community.none' | transloco }}</p>
      }
      @if (hidden() > 0) {
        <button mat-stroked-button type="button" class="more" (click)="more()">
          {{ 'models.more' | transloco: { count: hidden() } }}
        </button>
      }
    } @else if (!error()) {
      <p>{{ 'common.loading' | transloco }}</p>
    }
  `,
  styles: `
    .state {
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
  /** The purpose to look for; empty for all. */
  private readonly purpose = signal('');
  private readonly most = signal(AT_ONCE);
  /** One ready-made model: an older one is only for the person who already has it. */
  private readonly offered = computed(() => {
    const chosen = this.chosen();
    if (!chosen) {
      return [];
    }
    const newest = newestStarter(chosen.models);
    return chosen.models.filter(
      (m) =>
        !m.starter ||
        m.id === newest?.id ||
        this.stateOf(m) !== null ||
        chosen.elsewhere.some((other) => other.package.modelId === m.id),
    );
  });
  /** Only purposes that some model has; with few models there is nothing to look for. */
  protected readonly purposes = computed(() => {
    const models = this.offered();
    return models.length > AT_ONCE
      ? PURPOSES.filter((p) => models.some((m) => m.purpose === p))
      : [];
  });
  private readonly matching = computed(() =>
    this.offered().filter((m) => !this.purpose() || m.purpose === this.purpose()),
  );
  protected readonly shown = computed(() => this.matching().slice(0, this.most()));
  protected readonly hidden = computed(() => this.matching().length - this.shown().length);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.chosen.set(await this.device.load());
    } catch (e) {
      this.error.set(devicesErrorKey(e));
    }
  }

  protected title(model: PublishedModel): string {
    return this.device.title(model, this.chosen()!);
  }

  protected names(model: PublishedModel): ClassNameList {
    return this.chosen()!.library.with(model.classNames);
  }

  protected choose(purpose: string): void {
    this.purpose.set(purpose);
    this.most.set(AT_ONCE);
  }

  protected more(): void {
    this.most.update((n) => n + AT_ONCE);
  }

  protected items(model: PublishedModel): string {
    return this.device.itemsOf(model, this.chosen()!, MOST_NAMES);
  }

  /** Nothing to say about a model that the person has not chosen. */
  protected stateOf(model: PublishedModel): ModelState | null {
    const { model: chosen, state } = this.chosen()!;
    return model.id === chosen?.id && state !== 'new' ? state : null;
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
