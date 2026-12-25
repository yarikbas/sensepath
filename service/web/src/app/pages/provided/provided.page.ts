import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { More, Paged } from '../../core/screens/more';
import { ChosenModel, DeviceModel } from '../../core/devices/device-model';
import { devicesErrorKey } from '../../core/devices/devices-errors';
import { injectFocusAfterRender } from '../../core/ui/focus';

/** More names than this are not remembered by ear. */
const MOST_NAMES = 10;

/** Items that need no photos (`/device/model/add/provided`): the model knows them already. */
@Component({
  selector: 'app-provided-page',
  imports: [RouterLink, MatButtonModule, More, TranslocoPipe],
  template: `
    <h1>{{ 'pages.provided' | transloco }}</h1>
    @if (error(); as e) {
      <p role="alert" class="error">{{ e | transloco }}</p>
    }
    <p role="status" tabindex="-1">
      @if (added(); as names) {
        {{ 'provided.added' | transloco: { names } }}
      }
    </p>
    @if (added()) {
      <p>
        <a mat-flat-button routerLink="/device/model/items">{{ 'pages.items' | transloco }}</a>
      </p>
    }

    @if (chosen(); as c) {
      @if (c.silent.length > 0) {
        <p class="intro">{{ 'provided.intro' | transloco }}</p>
        <form (submit)="$event.preventDefault(); add()">
          <fieldset>
            <legend>{{ 'provided.choose' | transloco }}</legend>
            @for (key of silent.shown(); track key) {
              <label class="choice">
                <input
                  type="checkbox"
                  [checked]="marked().has(key)"
                  (change)="mark(key, $any($event.target).checked)"
                />
                {{ c.names.of(key) }}
              </label>
            }
          </fieldset>
          <app-more [list]="silent" />
          <button mat-flat-button type="submit" [disabled]="busy()" disabledInteractive>
            {{ 'provided.add' | transloco }}
          </button>
        </form>
      } @else if (c.model) {
        <p class="all-on" role="status">{{ 'provided.allOn' | transloco }}</p>
      }
      @if (others(); as names) {
        <p class="others">{{ 'provided.others' | transloco: { names } }}</p>
        <div class="choices">
          <a routerLink="/device/community">{{ 'pages.community' | transloco }}</a>
        </div>
      }
    } @else if (!error()) {
      <p>{{ 'common.loading' | transloco }}</p>
    }
  `,
  styles: `
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class ProvidedPage implements OnInit {
  private readonly device = inject(DeviceModel);
  private readonly focus = injectFocusAfterRender();

  protected readonly chosen = signal<ChosenModel | null>(null);
  protected readonly silent = new Paged(computed(() => this.chosen()?.silent ?? []));
  protected readonly marked = signal<ReadonlySet<string>>(new Set());
  protected readonly added = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** What the person would get with another model. */
  protected readonly others = computed(() => {
    const c = this.chosen();
    return c ? this.device.listOf(this.device.newItems(c), MOST_NAMES) : '';
  });

  async ngOnInit(): Promise<void> {
    try {
      this.chosen.set(await this.device.load());
    } catch (e) {
      this.error.set(devicesErrorKey(e));
    }
  }

  protected mark(key: string, on: boolean): void {
    this.marked.update((marked) => {
      const next = new Set(marked);
      if (on) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
  }

  protected async add(): Promise<void> {
    const chosen = this.chosen()!;
    const keys = chosen.silent.filter((k) => this.marked().has(k));
    if (this.busy()) {
      return;
    }
    this.added.set(null);
    if (keys.length === 0) {
      this.error.set('provided.nothingChosen');
      return;
    }
    this.error.set(null);
    this.busy.set(true);
    try {
      this.chosen.set(await this.device.callOut(chosen, [...chosen.active, ...keys]));
      this.marked.set(new Set());
      this.added.set(keys.map((k) => chosen.names.of(k)).join(', '));
      // The form is gone when nothing is left to add.
      this.focus('[role="status"]');
    } catch (e) {
      this.error.set(devicesErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }
}
