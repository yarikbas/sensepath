import { Component, OnInit, computed, inject, input, signal, viewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@jsverse/transloco';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import { ConfigurationDraft } from '../../core/configurations/draft';
import { Dictate } from '../../core/dictation/dictate';
import { Part, Parts } from '../../core/screens/parts';
import { MAX_NAME, Thing, ThingList, Things } from '../../core/things/things';
import { Flash } from '../../core/ui/flash';
import { Icon } from '../../core/ui/icon';
import { PageError } from '../../core/ui/page-error';

/** A new own thing: its name, and whether it is this very thing or any such one (`/items/new`). */
@Component({
  selector: 'app-item-new-page',
  imports: [
    PageError,
    Dictate,
    Icon,
    Part,
    Parts,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  template: `
    <h1>{{ 'pages.itemNew' | transloco }}</h1>
    @if (error(); as e) {
      <app-page-error [error]="e" [loaded]="!!things()" />
    }
    @if (things()) {
      <form (submit)="next($event)" novalidate>
        <app-parts steps>
          <div appPart="name" partTitle="items.nameIt" [partControl]="called">
            <mat-form-field appearance="outline" subscriptSizing="dynamic">
              <mat-label>{{ 'items.nameIt' | transloco }}</mat-label>
              <input
                matInput
                #nameField
                [formControl]="called"
                required
                [maxlength]="mostName"
                autocomplete="off"
              />
              <app-dictate matSuffix [for]="nameField" />
              <mat-hint>{{ 'items.nameHint' | transloco }}</mat-hint>
              @if (called.hasError('required')) {
                <mat-error>{{ 'items.nameRequired' | transloco }}</mat-error>
              }
              @if (called.hasError('taken')) {
                <mat-error>{{
                  'items.nameTaken' | transloco: { name: called.value.trim() }
                }}</mat-error>
              }
            </mat-form-field>
          </div>
          <div appPart="kind" partTitle="items.mineOrAny">
            @if (alike(); as names) {
              <p class="alike">{{ 'items.alike' | transloco: { names } }}</p>
            }
            <ul class="choices">
              <li>
                <app-icon name="thing" />
                <button
                  type="button"
                  class="mine"
                  [attr.aria-disabled]="busy() || null"
                  (click)="create(false)"
                >
                  {{ 'items.mine' | transloco }}
                </button>
                <p>{{ 'items.mineHint' | transloco }}</p>
              </li>
              <li>
                <app-icon name="group" />
                <button
                  type="button"
                  class="any"
                  [attr.aria-disabled]="busy() || null"
                  (click)="any()"
                >
                  {{ 'items.any' | transloco }}
                </button>
                <p>
                  @if (ready(); as thing) {
                    {{ 'items.anyIsHere' | transloco: { name: thing.name } }}
                  } @else {
                    {{ 'items.anyHint' | transloco }}
                  }
                </p>
              </li>
            </ul>
          </div>
        </app-parts>
        @if (!isLast()) {
          <button mat-flat-button type="submit" data-next>{{ 'common.next' | transloco }}</button>
        }
      </form>
    } @else if (!error()) {
      <p data-unsaid data-loading>{{ 'common.loading' | transloco }}</p>
    }
  `,
})
export class ItemNewPage implements OnInit {
  private readonly source = inject(Things);
  private readonly draft = inject(ConfigurationDraft);
  private readonly flash = inject(Flash);
  private readonly router = inject(Router);

  /** What the person has just looked for in vain. */
  readonly name = input<string>();
  /** The configuration it is for: `draft` or an id. */
  readonly for = input<string>();

  private readonly parts = viewChild(Parts);
  protected readonly isLast = computed(() => this.parts()?.last() ?? false);
  protected readonly mostName = MAX_NAME;
  protected readonly things = signal<ThingList | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly called = new FormControl('', {
    nonNullable: true,
    validators: [
      Validators.required,
      ({ value }) => (value.trim() ? null : { required: true }),
      ({ value }) => (this.things?.()?.named(value) ? { taken: true } : null),
    ],
  });
  private readonly said = signal('');
  /** Own things with a like name: the person will tell them apart by ear. */
  protected readonly alike = computed(() =>
    (this.things()?.like(this.said()) ?? []).map((t) => t.name).join(', '),
  );
  /** The catalogue has such things already. */
  protected readonly ready = computed<Thing | null>(
    () => this.things()?.inCatalogue(this.said())[0] ?? null,
  );

  constructor() {
    this.called.valueChanges.subscribe((name) => this.said.set(name));
  }

  async ngOnInit(): Promise<void> {
    try {
      this.things.set(await this.source.load());
      const name = this.name()?.trim();
      if (name) {
        this.called.setValue(name.charAt(0).toLocaleUpperCase() + name.slice(1));
      }
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    }
  }

  protected next(event: Event): void {
    event.preventDefault();
    this.parts()?.next();
  }

  protected async any(): Promise<void> {
    if (this.busy()) {
      return;
    }
    const thing = this.ready();
    if (!thing) {
      await this.create(true);
      return;
    }
    if (this.for()) {
      await this.backWith(thing);
    } else {
      this.flash.show('items.inCatalogue', { name: thing.name });
      await this.router.navigateByUrl('/configurations');
    }
  }

  protected async create(any: boolean): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const thing = await this.source.create(this.called.value.trim(), any, this.things()!);
      if (!any) {
        this.draftFor()?.add(thing);
        await this.router.navigate(['/items', thing.id], {
          queryParams: { for: this.for() },
          replaceUrl: true,
        });
      } else if (this.for()) {
        await this.backWith(thing);
      } else {
        this.flash.show('items.anySaved', { name: thing.name });
        await this.router.navigateByUrl('/items', { replaceUrl: true });
      }
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }

  private draftFor(): ConfigurationDraft | null {
    return this.draft.at(this.for()) ? this.draft : null;
  }

  private async backWith(thing: Thing): Promise<void> {
    this.draftFor()?.add(thing);
    this.flash.show('configuration.added', { name: thing.name });
    await this.router.navigate(['/configurations', this.for()], { replaceUrl: true });
  }
}
