import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import { ThingList, Things } from '../../core/things/things';
import { ThingCommands } from '../../core/things/thing-commands';
import { VoiceControlService } from '../../core/voice/voice-control.service';
import { ThingSearch } from './thing-search';

/** "Чи є парасоля?" The catalogue answers yes or no; the whole list only when asked (`/configurations/catalogue`). */
@Component({
  selector: 'app-catalogue-page',
  imports: [RouterLink, MatButtonModule, ThingSearch, TranslocoPipe],
  template: `
    <h1>{{ 'pages.catalogue' | transloco }}</h1>
    @if (error(); as e) {
      <p role="alert" class="error">{{ e | transloco }}</p>
    }
    @if (things(); as list) {
      <p>{{ 'catalogue.intro' | transloco: { count: list.catalogue.length } }}</p>
      <app-thing-search
        label="catalogue.ask"
        button="catalogue.find"
        (asked)="answer.set(find($event))"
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
        [attr.aria-expanded]="isWhole()"
        (click)="isWhole.set(!isWhole())"
      >
        {{ (isWhole() ? 'catalogue.hide' : 'catalogue.all') | transloco }}
      </button>
      @if (isWhole()) {
        <ul class="names">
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
  private readonly commands = inject(ThingCommands);
  private readonly i18n = inject(TranslocoService);

  protected readonly things = signal<ThingList | null>(null);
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
    try {
      this.things.set(await this.source.load());
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    }
  }

  protected find(name: string): { text: string; missing: string | null } {
    const found = this.things()!.inCatalogue(name);
    return found.length > 0
      ? {
          text: this.i18n.translate('catalogue.yes', {
            names: found.map((t) => t.name).join(', '),
          }),
          missing: null,
        }
      : { text: this.i18n.translate('catalogue.no', { name }), missing: name };
  }

  /** "Чи є парасоля?" said aloud; the answer on the screen is said by itself. */
  private hear(said: string): string | null {
    const command = this.things() && this.commands.of(said);
    if (command?.what !== 'ask' || !command.name) {
      return null;
    }
    this.answer.set(this.find(command.name));
    return '';
  }
}
