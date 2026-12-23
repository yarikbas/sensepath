import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { ChosenModel, DeviceModel } from '../../core/devices/device-model';
import { devicesErrorKey } from '../../core/devices/devices-errors';
import { injectFocusAfterRender } from '../../core/ui/focus';

/** More names than this are not remembered by ear. */
const MOST_NAMES = 10;

/** Items that need no photos (`/device/model/add/provided`): the model knows them already. */
@Component({
  selector: 'app-provided-page',
  imports: [RouterLink, MatButtonModule, TranslocoPipe],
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
        <p>{{ 'provided.intro' | transloco }}</p>
        <form (submit)="$event.preventDefault(); add()">
          <fieldset>
            <legend>{{ 'provided.choose' | transloco }}</legend>
            @for (key of c.silent; track key) {
              <label>
                <input
                  type="checkbox"
                  [checked]="marked().has(key)"
                  (change)="mark(key, $any($event.target).checked)"
                />
                {{ c.names.of(key) }}
              </label>
            }
          </fieldset>
          <button mat-flat-button type="submit" [disabled]="busy()" disabledInteractive>
            {{ 'provided.add' | transloco }}
          </button>
        </form>
      } @else if (c.model) {
        <p class="all-on" role="status">{{ 'provided.allOn' | transloco }}</p>
      }
      @if (others(); as names) {
        <p class="others">{{ 'provided.others' | transloco: { names } }}</p>
        <p>
          <a routerLink="/device/community">{{ 'pages.community' | transloco }}</a>
        </p>
      }
    } @else if (!error()) {
      <p>{{ 'common.loading' | transloco }}</p>
    }
  `,
  styles: `
    fieldset {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
      gap: 0.25rem 1.5rem;
      margin-bottom: 1rem;
      border: 1px solid var(--mat-sys-outline);
      border-radius: 8px;
    }
    label {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      min-height: 2rem;
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class ProvidedPage implements OnInit {
  private readonly device = inject(DeviceModel);
  private readonly focus = injectFocusAfterRender();

  protected readonly chosen = signal<ChosenModel | null>(null);
  protected readonly marked = signal<ReadonlySet<string>>(new Set());
  protected readonly added = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** What the person would get with another model. */
  protected readonly others = computed(() => {
    const c = this.chosen();
    const known = c?.model?.labels ?? [];
    const keys = new Set(c?.models.flatMap((m) => m.labels).filter((l) => !known.includes(l)));
    return c && keys.size > 0 ? this.device.listOf([...keys], c.names, MOST_NAMES) : null;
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
