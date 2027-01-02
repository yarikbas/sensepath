import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ConfigurationDraft } from '../../core/configurations/draft';
import { trainingNote } from '../../core/configurations/training-note';
import { devicesErrorKey } from '../../core/devices/devices-errors';
import { Configuration } from '../../core/devices/devices.models';
import { DevicesKnowledge, MyDevices, loadedDevices, newestOf } from '../../core/devices/loaded';
import { More, Paged } from '../../core/screens/more';
import { ThingList, Things } from '../../core/things/things';
import { FlashPlace } from '../../core/ui/flash';
import { Icon } from '../../core/ui/icon';
import { PageError } from '../../core/ui/page-error';

/** What the device can look for: the configurations of the person (`/configurations`). */
@Component({
  selector: 'app-configurations-page',
  imports: [PageError, FlashPlace, Icon, More, RouterLink, MatButtonModule, TranslocoPipe],
  template: `
    <h1>{{ 'pages.configurations' | transloco }}</h1>
    <p class="intro">{{ 'configurations.intro' | transloco }}</p>
    <app-flash />
    @if (error(); as e) {
      <app-page-error [error]="e" [loaded]="!!known()" />
    }
    @if (known(); as k) {
      @if (k.configurations.length === 0) {
        <p class="empty">{{ 'configurations.empty' | transloco }}</p>
      }
      <ul class="choices mine">
        @if (unsaved(); as draft) {
          <li>
            <app-icon name="rename" />
            <a routerLink="/configurations/draft">{{ draft.name }}</a>
            <p>{{ 'configurations.neverSaved' | transloco }}</p>
          </li>
        }
        @for (c of shown.shown(); track c.id) {
          <li>
            <app-icon name="configurations" />
            <a [routerLink]="['/configurations', c.id]">{{ c.name }}</a>
            <p>{{ about(c, k) }}</p>
          </li>
        }
      </ul>
      <app-more [list]="shown" />
      <a [matButton]="isFirst() ? 'filled' : 'outlined'" routerLink="/configurations/new">
        <app-icon name="add" />{{ 'pages.configurationNew' | transloco }}
      </a>
      <a mat-stroked-button routerLink="/configurations/catalogue">
        <app-icon name="search" />{{ 'pages.catalogue' | transloco }}
      </a>
    } @else if (!error()) {
      <p data-unsaid data-loading>{{ 'common.loading' | transloco }}</p>
    }
  `,
})
export class ConfigurationsPage implements OnInit {
  private readonly devices = inject(MyDevices);
  private readonly thingsOf = inject(Things);
  private readonly draft = inject(ConfigurationDraft);
  private readonly i18n = inject(TranslocoService);

  protected readonly known = signal<DevicesKnowledge | null>(null);
  private readonly things = signal<ThingList | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly shown = new Paged(computed(() => this.known()?.configurations ?? []));
  /** A new one that the person has left before saving. */
  protected readonly unsaved = computed(() => {
    const draft = this.draft.now();
    return draft && draft.id === null ? draft : null;
  });
  protected readonly isFirst = computed(
    () => this.known()?.configurations.length === 0 && !this.unsaved(),
  );

  async ngOnInit(): Promise<void> {
    try {
      const [known, things] = await Promise.all([
        this.devices.load(),
        // Only for the names of what a model is learning.
        this.thingsOf.load().catch(() => null),
      ]);
      this.things.set(things);
      this.known.set(known);
    } catch (e) {
      this.error.set(devicesErrorKey(e));
    }
  }

  /** "Речей: 13. Завантажено на пристрій «SensePath»." */
  protected about(configuration: Configuration, known: DevicesKnowledge): string {
    const { id, things, items, training } = configuration;
    const list = this.things();
    const isLearning = training !== null && training.finishedAt === null;
    return [
      this.i18n.translate('configurations.count', { count: things.length + items.length }),
      this.draft.now()?.id === id && this.draft.changed()
        ? this.i18n.translate('configurations.unsaved')
        : '',
      list && isLearning ? trainingNote(configuration, list, this.i18n) : '',
      this.whereItIs(id, known),
    ]
      .filter(Boolean)
      .join(' ');
  }

  private whereItIs(id: string, known: DevicesKnowledge): string {
    if (newestOf(known.packages)?.configurationId !== id) {
      return '';
    }
    const there = loadedDevices(known).filter((d) => ['working', 'behind'].includes(d.state));
    if (there.length === 0) {
      return '';
    }
    const isOld = there.some((d) => d.state === 'behind');
    return this.i18n.translate(isOld ? 'configurations.behind' : 'configurations.onDevice', {
      device: there.map((d) => d.device.name).join(', '),
    });
  }
}
