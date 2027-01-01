import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import { DevicesApi } from '../../core/devices/devices-api';
import { ThingList, Things } from '../../core/things/things';
import { ThingCommands } from '../../core/things/thing-commands';
import { VoiceControlService } from '../../core/voice/voice-control.service';
import { ThingSearch } from './thing-search';
import { PageError } from '../../core/ui/page-error';

/** "Чи є парасоля?" The catalogue answers yes or no; the whole list only when asked (`/configurations/catalogue`). */
@Component({
  selector: 'app-catalogue-page',
  imports: [PageError, RouterLink, MatButtonModule, ThingSearch, TranslocoPipe],
  template: `
    <h1>{{ 'pages.catalogue' | transloco }}</h1>
    @if (error(); as e) {
      <app-page-error [error]="e" [loaded]="!!things()" />
    }
    @if (things(); as list) {
      <p>{{ 'catalogue.intro' | transloco: { count: list.catalogue.length } }}</p>
      <app-thing-search
        label="catalogue.ask"
        button="catalogue.find"
        (asked)="answer.set(find($event))"
        (changed)="answer.set(null)"
      />
      <!-- Written anew each time: the same answer to the same question is said again. -->
      <p role="status" class="answer">
        @for (a of answers(); track a) {
          <span>{{ a.text }}</span>
        }
      </p>
      @if (answer()?.missing; as name) {
        <a
          mat-stroked-button
          class="own"
          routerLink="/items/new"
          [queryParams]="{ name, part: 'kind' }"
          >{{ 'catalogue.addOwn' | transloco }}</a
        >
      }
      <button
        mat-stroked-button
        type="button"
        class="all"
        aria-controls="names"
        [attr.aria-expanded]="isWhole()"
        (click)="isWhole.set(!isWhole())"
      >
        {{ (isWhole() ? 'catalogue.hide' : 'catalogue.all') | transloco }}
      </button>
      @if (isWhole()) {
        <ul id="names" class="names">
          @for (t of list.catalogue; track t.key) {
            <li>{{ t.name }}</li>
          }
        </ul>
      }
    } @else if (!error()) {
      <p data-unsaid data-loading>{{ 'common.loading' | transloco }}</p>
    }
  `,
  styleUrl: './things.scss',
})
export class CataloguePage implements OnInit {
  private readonly source = inject(Things);
  private readonly devices = inject(DevicesApi);
  private readonly commands = inject(ThingCommands);
  private readonly i18n = inject(TranslocoService);

  protected readonly things = signal<ThingList | null>(null);
  /** What ready models can find; null while nobody knows. */
  private readonly learned = signal<ReadonlySet<string> | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly isWhole = signal(false);
  /** `missing`: the thing that is not in the catalogue, as the person called it. */
  protected readonly answer = signal<{ text: string; missing: string | null } | null>(null);
  protected readonly answers = computed(() => {
    const answer = this.answer();
    return answer ? [answer] : [];
  });

  constructor() {
    const stop = inject(VoiceControlService).setPageHandler((said) => this.hear(said));
    inject(DestroyRef).onDestroy(stop);
  }

  async ngOnInit(): Promise<void> {
    // The catalogue is of use without it.
    void this.devices.models().then(
      (models) => this.learned.set(new Set(models.flatMap((m) => m.labels))),
      () => undefined,
    );
    try {
      this.things.set(await this.source.load());
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    }
  }

  protected find(name: string): { text: string; missing: string | null } {
    const found = this.things()!.inCatalogue(name);
    if (found.length === 0) {
      return { text: this.i18n.translate('catalogue.no', { name }), missing: name };
    }
    const names = (things: typeof found) => things.map((t) => t.name).join(', ');
    const learned = this.learned();
    const strange = learned ? found.filter((t) => !learned.has(t.key)) : [];
    return {
      text: [
        this.i18n.translate('catalogue.yes', { names: names(found) }),
        strange.length > 0
          ? this.i18n.translate('catalogue.notYet', { names: names(strange) })
          : '',
      ]
        .filter(Boolean)
        .join(' '),
      missing: null,
    };
  }

  /** "Чи є парасоля?" said aloud; the answer on the screen is said by itself. */
  private hear(said: string): string | null {
    const things = this.things();
    if (!things) {
      return null;
    }
    // The name alone asks about it too, and "додай чашку" hears where that is done.
    const command = this.commands.of(said) ?? { what: 'bare', name: said };
    const isBare = command.what === 'bare';
    if (
      command.what === 'remove' ||
      !command.name ||
      (isBare && things.inCatalogue(said).length === 0)
    ) {
      return null;
    }
    this.answer.set(this.find(command.name));
    return '';
  }
}
