import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import {
  ChosenModel,
  DeviceModel,
  ModelState,
  newestStarter,
} from '../../core/devices/device-model';
import { devicesErrorKey } from '../../core/devices/devices-errors';
import { PublishedModel } from '../../core/devices/devices.models';
import { ClassNameList } from '../../core/catalog/class-names';
import { Overview, Part, Parts } from '../../core/screens/parts';
import { PURPOSES } from '../../core/training/training.models';
import { QualityWords } from '../quality/quality-words';

/** More names than this are not remembered by ear. */
const MOST_NAMES = 7;
/** Fewer models are quickly listened to one after another. */
const FEW_MODELS = 5;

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
    Overview,
    Part,
    Parts,
  ],
  template: `
    <h1>{{ 'pages.community' | transloco }}</h1>
    <p class="intro">{{ 'community.intro' | transloco }}</p>
    <p class="intro">{{ 'community.honest' | transloco }}</p>
    @if (error(); as e) {
      <p role="alert" class="error">{{ e | transloco }}</p>
    }
    @if (chosen(); as c) {
      <app-parts>
        @if (purposes().length > 1) {
          <mat-form-field appOverview appearance="outline" subscriptSizing="dynamic">
            <mat-label>{{ 'purposes.label' | transloco }}</mat-label>
            <select matNativeControl #filter (change)="choose(filter.value)">
              <option value="">{{ 'purposes.any' | transloco }}</option>
              @for (p of purposes(); track p) {
                <option [value]="p">{{ 'purposes.' + p | transloco }}</option>
              }
            </select>
          </mat-form-field>
        }
        @for (m of matching(); track m.id) {
          <section
            [appPart]="m.id"
            [partName]="title(m)"
            [partHint]="hint(m)"
            [attr.aria-labelledby]="'model-' + m.id"
          >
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
                <a mat-flat-button routerLink="/device/model">{{ 'pages.model' | transloco }}</a>
              }
              @case ('building') {
                <a mat-flat-button routerLink="/packages">{{ 'pages.packages' | transloco }}</a>
              }
              @case ('ready') {
                <a mat-flat-button routerLink="/packages">{{ 'pages.packages' | transloco }}</a>
              }
              @default {
                <button
                  mat-flat-button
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
        }
      </app-parts>
      @if (matching().length === 0) {
        <p class="empty">{{ 'community.none' | transloco }}</p>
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
  private readonly i18n = inject(TranslocoService);

  protected readonly chosen = signal<ChosenModel | null>(null);
  protected readonly busy = signal(false);
  /** The purpose to look for; empty for all. */
  private readonly purpose = signal('');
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
    return models.length > FEW_MODELS
      ? PURPOSES.filter((p) => models.some((m) => m.purpose === p))
      : [];
  });
  protected readonly matching = computed(() =>
    this.offered().filter((m) => !this.purpose() || m.purpose === this.purpose()),
  );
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
  }

  protected items(model: PublishedModel): string {
    return this.device.itemsOf(model, this.chosen()!, MOST_NAMES);
  }

  /** Nothing to say about a model that the person has not chosen. */
  protected stateOf(model: PublishedModel): ModelState | null {
    const { model: chosen, state } = this.chosen()!;
    return model.id === chosen?.id && state !== 'new' ? state : null;
  }

  /** What to know before opening it: whether it is on the device or what it recognises. */
  protected hint(model: PublishedModel): string {
    const state = this.stateOf(model);
    return state
      ? this.i18n.translate(`community.state.${state}`)
      : this.i18n.translate('community.items', { names: this.items(model) });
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
