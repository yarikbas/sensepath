import { Component, DestroyRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { SubscriptionNote } from '../../core/billing/subscription-note';
import { DRAFT } from '../../core/configurations/address';
import { ConfigurationDraft } from '../../core/configurations/draft';
import { UnsavedChanges } from '../../core/configurations/unsaved';
import { ReadyModelList, ReadyModels } from '../../core/configurations/ready-models';
import { DevicesApi } from '../../core/devices/devices-api';
import { devicesErrorKey } from '../../core/devices/devices-errors';
import { PublishedModel } from '../../core/devices/devices.models';
import { Dictate } from '../../core/dictation/dictate';
import { More, Paged } from '../../core/screens/more';
import { Part, Parts } from '../../core/screens/parts';
import { MAX_NAME, ThingList, Things } from '../../core/things/things';
import { ThingCommands } from '../../core/things/thing-commands';
import { Icon } from '../../core/ui/icon';
import { VoiceControlService } from '../../core/voice/voice-control.service';
import { PageError } from '../../core/ui/page-error';

/** A new configuration: its name and the ready model it starts from (`/configurations/new`). */
@Component({
  selector: 'app-configuration-new-page',
  imports: [
    PageError,
    Dictate,
    Icon,
    More,
    Part,
    Parts,
    ReactiveFormsModule,
    SubscriptionNote,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  template: `
    <h1>{{ 'pages.configurationNew' | transloco }}</h1>
    @if (error(); as e) {
      <app-page-error [error]="e" [loaded]="!!models()" />
    }
    @if (models(); as list) {
      <app-subscription-note />
      <form (submit)="next($event)" novalidate>
        <app-parts steps>
          <div appPart="name" partTitle="configuration.nameIt" [partControl]="name">
            <mat-form-field appearance="outline" subscriptSizing="dynamic">
              <mat-label>{{ 'configuration.nameIt' | transloco }}</mat-label>
              <input
                matInput
                #nameField
                [formControl]="name"
                required
                [maxlength]="mostName"
                autocomplete="off"
                (focus)="nameField.select()"
              />
              <app-dictate matSuffix [for]="nameField" />
              <mat-hint>{{ 'configuration.nameHint' | transloco }}</mat-hint>
              @if (name.hasError('required')) {
                <mat-error>{{ 'devicesErrors.InvalidConfigurationName' | transloco }}</mat-error>
              }
              @if (name.hasError('taken')) {
                <mat-error>{{ 'devicesErrors.ConfigurationNameTaken' | transloco }}</mat-error>
              }
            </mat-form-field>
          </div>
          <div appPart="model" partTitle="configuration.model">
            <p>{{ 'configuration.modelHint' | transloco }}</p>
            <ul class="choices models">
              @for (m of shown.shown(); track m.id) {
                <li>
                  <app-icon name="box" />
                  <button type="button" (click)="begin(m)">{{ list.title(m, things()!) }}</button>
                  <p>{{ list.about(m, things()!) }}</p>
                </li>
              }
            </ul>
            <app-more [list]="shown" />
            @if (list.offered.length === 0) {
              <p>{{ 'configuration.noModels' | transloco }}</p>
            }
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
  styleUrl: './things.scss',
})
export class ConfigurationNewPage implements OnInit {
  private readonly api = inject(DevicesApi);
  private readonly thingsOf = inject(Things);
  private readonly modelsOf = inject(ReadyModels);
  private readonly draft = inject(ConfigurationDraft);
  private readonly unsaved = inject(UnsavedChanges);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);
  private readonly commands = inject(ThingCommands);

  private readonly parts = viewChild(Parts);
  protected readonly isLast = computed(() => this.parts()?.last() ?? false);
  protected readonly mostName = MAX_NAME;
  protected readonly models = signal<ReadyModelList | null>(null);
  protected readonly things = signal<ThingList | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly shown = new Paged(computed(() => this.models()?.offered ?? []));
  private taken: readonly string[] = [];

  protected readonly name = new FormControl('', {
    nonNullable: true,
    validators: [
      Validators.required,
      ({ value }) => (value.trim() ? null : { required: true }),
      ({ value }) => (this.taken?.includes(lower(value)) ? { taken: true } : null),
    ],
  });

  constructor() {
    const stop = inject(VoiceControlService).setPageHandler((said) => this.hear(said));
    inject(DestroyRef).onDestroy(stop);
  }

  async ngOnInit(): Promise<void> {
    try {
      const [things, models, configurations] = await Promise.all([
        this.thingsOf.load(),
        this.modelsOf.load(),
        this.api.configurations(),
      ]);
      this.taken = configurations.map((c) => lower(c.name));
      this.name.setValue(this.freeName());
      this.things.set(things);
      this.models.set(models);
    } catch (e) {
      this.error.set(devicesErrorKey(e));
    }
  }

  protected next(event: Event): void {
    event.preventDefault();
    this.parts()?.next();
  }

  /** It starts with everything the model knows: to take away is easier than to remember what there is. */
  protected async begin(model: PublishedModel): Promise<void> {
    if (this.draft.changed()) {
      try {
        if (!(await this.unsaved.settle())) return;
      } catch (e) {
        this.error.set(devicesErrorKey(e));
        return;
      }
    }
    this.draft.begin(this.name.value.trim(), model.id, model.labels);
    await this.router.navigate(['/configurations', DRAFT], { replaceUrl: true });
  }

  /** "Додай ключі" and "чи є ключі" come here a page too early. */
  private hear(said: string): string | null {
    const [command, models, things] = [this.commands.of(said), this.models(), this.things()];
    if (!command || !models || !things) {
      return null;
    }
    if (command.what === 'add') {
      return this.i18n.translate('configuration.modelFirst');
    }
    if (command.what !== 'ask' || !command.name) {
      return null;
    }
    const wanted = things.inCatalogue(command.name);
    const knowing = models.offered.filter((m) => wanted.some((t) => m.labels.includes(t.key)));
    return knowing.length > 0
      ? this.i18n.translate('configuration.modelsKnow', {
          name: wanted.find((t) => knowing[0].labels.includes(t.key))!.name,
          models: knowing.map((m) => `«${models.title(m, things)}»`).join(', '),
        })
      : this.i18n.translate('configuration.noModelKnows', {
          name: wanted[0]?.name ?? command.name,
        });
  }

  /** A name to agree with instead of writing one: "Моя конфігурація 2". */
  private freeName(): string {
    const name = this.i18n.translate('configuration.usualName');
    for (let i = 1; ; i++) {
      const free = i === 1 ? name : `${name} ${i}`;
      if (!this.taken.includes(lower(free))) {
        return free;
      }
    }
  }
}

const lower = (name: string) => name.trim().toLocaleLowerCase();
