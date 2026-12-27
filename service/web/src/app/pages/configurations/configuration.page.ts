import {
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ConfigurationDraft } from '../../core/configurations/draft';
import { ReadyModelList, ReadyModels } from '../../core/configurations/ready-models';
import { timeOf, trainingNote } from '../../core/configurations/training-note';
import { DevicesApi } from '../../core/devices/devices-api';
import { devicesErrorKey } from '../../core/devices/devices-errors';
import { Configuration } from '../../core/devices/devices.models';
import { Dictate } from '../../core/dictation/dictate';
import { More, Paged } from '../../core/screens/more';
import { Overview, Part, Parts } from '../../core/screens/parts';
import { ThingCommands } from '../../core/things/thing-commands';
import { MAX_NAME, Thing, ThingList, Things } from '../../core/things/things';
import { News } from '../../core/news/news.service';
import { Confirm } from '../../core/ui/confirm';
import { Flash, FlashPlace } from '../../core/ui/flash';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { VoiceControlService } from '../../core/voice/voice-control.service';
import { ThingSearch } from './thing-search';

/** The address of a configuration that has never been saved. */
export const DRAFT = 'draft';
const LIST = '/configurations';

interface Message {
  key: string;
  params?: Record<string, unknown>;
}

/** One configuration: what the device looks for, adding and removing (`/configurations/:id`). */
@Component({
  selector: 'app-configuration-page',
  imports: [
    Dictate,
    FlashPlace,
    More,
    Overview,
    Part,
    Parts,
    RouterLink,
    MatButtonModule,
    ThingSearch,
    TranslocoPipe,
  ],
  templateUrl: './configuration.page.html',
  styleUrl: './things.scss',
})
export class ConfigurationPage implements OnInit {
  protected readonly draft = inject(ConfigurationDraft);
  private readonly api = inject(DevicesApi);
  private readonly thingsOf = inject(Things);
  private readonly modelsOf = inject(ReadyModels);
  private readonly commands = inject(ThingCommands);
  private readonly confirm = inject(Confirm);
  private readonly flash = inject(Flash);
  private readonly news = inject(News);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);
  private readonly focus = injectFocusAfterRender();

  readonly id = input.required<string>();
  protected readonly mostName = MAX_NAME;

  private readonly parts = viewChild(Parts);
  private readonly search = viewChild(ThingSearch);

  private readonly things = signal<ThingList | null>(null);
  private readonly models = signal<ReadyModelList | null>(null);
  /** As the service has it: only it knows about the training. */
  private readonly saved = signal<Configuration | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly status = signal<Message | null>(null);
  /** The thing that nobody has, as the person called it. */
  protected readonly missing = signal('');
  /** The thing the person has asked about by voice: "додай" is about it. */
  private asked: Thing | null = null;

  private readonly model = computed(
    () => this.models()?.find(this.draft.now()?.modelId ?? '') ?? null,
  );
  /** With what only the ready model of this configuration knows. */
  protected readonly list = computed(() => {
    const model = this.model();
    return (model ? this.things()?.with(model) : this.things()) ?? null;
  });
  protected readonly modelName = computed(() => {
    const [model, list] = [this.model(), this.list()];
    return model && list
      ? this.models()!.title(model, list)
      : (this.saved()?.modelName ?? this.i18n.translate('configuration.noModel'));
  });
  protected readonly count = computed(() => this.inside().length);
  /** Once the selection changes, report the actual contents instead of the model's defaults. */
  protected readonly startingModel = computed(() => {
    const model = this.model();
    const draft = this.draft.now();
    const list = this.list();
    if (!draft || draft.id || draft.items.length || !model || !list) return null;
    const labels = model.labels;
    if (
      !labels.length ||
      labels.length !== draft.things.length ||
      !labels.every((key) => draft.things.includes(key))
    )
      return null;
    return {
      count: labels.length,
      names: labels
        .slice(0, 3)
        .map((key) => list.nameOf(key).toLocaleLowerCase())
        .join(', '),
    };
  });

  private readonly plurals = { uk: new Intl.PluralRules('uk'), en: new Intl.PluralRules('en') };
  protected modelSummary(count: number): string {
    const form = this.plurals[this.i18n.getActiveLang() === 'uk' ? 'uk' : 'en'].select(count);
    return 'configuration.recognizes.' + form;
  }
  protected readonly note = computed(() => {
    const list = this.list();
    return list ? trainingNote(this.saved()?.training ?? null, list, this.i18n) : '';
  });

  /** Own things first: there are few of them, and they are why a person makes a configuration. */
  protected readonly inside = computed<Thing[]>(() => {
    const [draft, list] = [this.draft.now(), this.list()];
    if (!draft || !list) {
      return [];
    }
    const own = draft.items.map(
      ({ itemId, classKey }): Thing =>
        list.own.find((t) => t.id === itemId) ?? {
          id: itemId,
          key: classKey,
          name: list.nameOf(classKey),
          state: 'unfinished',
        },
    );
    return [...own, ...list.catalogue.filter((t) => draft.things.includes(t.key))];
  });
  protected readonly left = computed(() => this.outside(this.list()?.catalogue));
  protected readonly ownLeft = computed(() => this.outside(this.list()?.own));
  private readonly found = signal<readonly Thing[]>([]);

  protected readonly insideShown = new Paged(this.inside);
  protected readonly leftShown = new Paged(this.left);
  protected readonly ownShown = new Paged(this.ownLeft);
  protected readonly options = new Paged(this.found);

  constructor() {
    const stop = inject(VoiceControlService).setPageHandler((said) => this.hear(said));
    inject(DestroyRef).onDestroy(stop);
  }

  async ngOnInit(): Promise<void> {
    const isNew = this.id() === DRAFT;
    if (isNew && this.draft.now()?.id !== null) {
      await this.router.navigateByUrl(`${LIST}/new`, { replaceUrl: true });
      return;
    }
    try {
      const [things, models, all] = await Promise.all([
        this.thingsOf.load(),
        this.modelsOf.load(),
        isNew ? [] : this.api.configurations(),
      ]);
      const configuration = all.find((c) => c.id === this.id());
      if (configuration) {
        this.saved.set(configuration);
        this.draft.open(configuration);
        const learned = configuration.training?.finishedAt;
        if (learned) {
          this.news.read(configuration.id, learned);
        }
      } else if (!isNew) {
        this.draft.drop();
        this.error.set('common.notFound');
        return;
      }
      this.things.set(things);
      this.models.set(models);
    } catch (e) {
      this.error.set(devicesErrorKey(e));
    }
  }

  protected open(part: string | null): void {
    this.parts()?.open(part);
  }

  /** The one thing with this name is added at once; otherwise the person is asked. */
  protected look(name: string): void {
    this.status.set(null);
    const found = this.list()!.find(name);
    const [only, ...others] = found;
    if (!only) {
      this.missing.set(name);
      this.open('missing');
    } else if (others.length === 0) {
      this.add(only);
    } else {
      this.found.set(this.outside(found));
      if (this.found().length > 0) {
        this.open('which');
      } else {
        this.tellItIsHere(only);
      }
    }
  }

  protected add(thing: Thing): void {
    if (this.draft.has(thing)) {
      this.tellItIsHere(thing);
      return;
    }
    this.draft.add(thing);
    this.flash.clear();
    this.status.set({ key: 'configuration.added', params: { name: thing.name } });
    this.search()?.clear();
    this.open('add');
  }

  protected remove(thing: Thing): void {
    this.draft.remove(thing);
    this.flash.clear();
    this.status.set({ key: 'configuration.removed', params: { name: thing.name } });
    // The pressed button is gone.
    this.focus(this.inside().length > 0 ? '.inside button' : '#things-title');
  }

  protected async rename(event: Event, name: string): Promise<void> {
    event.preventDefault();
    if (!name.trim()) {
      this.error.set('devicesErrors.InvalidConfigurationName');
      return;
    }
    this.draft.rename(name.trim());
    if (this.draft.now()?.id) {
      await this.save();
    } else {
      this.open(null);
    }
  }

  protected async save(): Promise<void> {
    await this.run(async () => {
      const saved = await this.draft.save();
      this.saved.set(saved);
      const { training } = saved;
      if (training && !training.finishedAt) {
        const names = training.things.map((key) => this.list()!.nameOf(key)).join(', ');
        const time = timeOf(training.expectedAt, this.i18n.getActiveLang());
        this.flash.show(
          training.demo ? 'configuration.savedLearningDemo' : 'configuration.savedLearning',
          { name: saved.name, names, time },
        );
        await this.router.navigateByUrl('/');
        return;
      }
      this.flash.show('configuration.saved', { name: saved.name });
      if (this.id() === saved.id) {
        this.open(null);
      } else {
        await this.router.navigate([LIST, saved.id], { replaceUrl: true });
      }
    });
  }

  protected async delete(): Promise<void> {
    const { id, name } = this.draft.now()!;
    await this.run(async () => {
      if (id) {
        await this.api.deleteConfiguration(id);
      }
      this.draft.drop();
      this.flash.show('configuration.deleted', { name });
      await this.router.navigateByUrl(LIST);
    });
  }

  /** Going to take photos of a thing for this configuration is not leaving it. */
  async mayLeave(url: string): Promise<boolean> {
    if (!this.draft.changed() || /^\/(items|configurations\/draft)/.test(url)) {
      return true;
    }
    const answer = await this.confirm.choose({
      title: 'configuration.saveFirst',
      text: 'configuration.saveFirstText',
      action: 'common.save',
      refuse: 'common.doNotSave',
      params: { name: this.draft.now()!.name },
    });
    if (answer === undefined) {
      return false;
    }
    if (!answer) {
      this.draft.drop();
      return true;
    }
    return this.run(async () => {
      const { name } = await this.draft.save();
      this.flash.show('configuration.saved', { name });
    });
  }

  private tellItIsHere({ name }: Thing): void {
    this.status.set({ key: 'configuration.already', params: { name } });
    this.search()?.clear();
  }

  private outside(things: readonly Thing[] | undefined): Thing[] {
    return things?.filter((t) => !this.draft.has(t)) ?? [];
  }

  /** What changes on the screen is said by itself, so there is nothing to answer then. */
  private hear(said: string): string | null {
    const command = this.commands.of(said);
    const list = this.list();
    if (!command || !list || this.busy()) {
      return null;
    }
    const { what, name } = command;
    if (what === 'ask') {
      return name ? this.answer(name, list) : null;
    }
    if (what === 'add') {
      if (name) {
        this.look(name);
      } else if (this.asked) {
        this.add(this.asked);
      } else {
        this.open('add');
      }
      return '';
    }
    const [thing, ...others] = list.find(name).filter((t) => this.draft.has(t));
    if (!thing) {
      return name ? this.i18n.translate('configuration.notHere', { name }) : null;
    }
    if (others.length > 0) {
      return this.i18n.translate('configuration.whichToRemove', {
        names: [thing, ...others].map((t) => t.name).join(', '),
      });
    }
    this.remove(thing);
    return '';
  }

  private answer(name: string, list: ThingList): string {
    const [thing] = list.find(name);
    this.asked = thing && !this.draft.has(thing) ? thing : null;
    const key = !thing
      ? 'catalogue.no'
      : this.asked
        ? 'configuration.yes'
        : 'configuration.already';
    return this.i18n.translate(key, { name: thing?.name ?? name });
  }

  /** True when it has worked. */
  private async run(action: () => Promise<void>): Promise<boolean> {
    if (this.busy()) {
      return false;
    }
    this.busy.set(true);
    this.error.set(null);
    this.status.set(null);
    this.flash.clear();
    try {
      await action();
      return true;
    } catch (e) {
      this.error.set(devicesErrorKey(e));
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
