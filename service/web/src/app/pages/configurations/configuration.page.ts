import {
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { SubscriptionNote } from '../../core/billing/subscription-note';
import { DRAFT } from '../../core/configurations/address';
import { ConfigurationDraft } from '../../core/configurations/draft';
import { ReadyModelList, ReadyModels } from '../../core/configurations/ready-models';
import { timeOf, trainingNote, unknownNote } from '../../core/configurations/training-note';
import { UnsavedChanges } from '../../core/configurations/unsaved';
import { DevicesApi } from '../../core/devices/devices-api';
import { devicesErrorKey } from '../../core/devices/devices-errors';
import { Configuration } from '../../core/devices/devices.models';
import { Dictate } from '../../core/dictation/dictate';
import { More, Paged } from '../../core/screens/more';
import { Overview, Part, Parts } from '../../core/screens/parts';
import { ThingCommands } from '../../core/things/thing-commands';
import { MAX_NAME, Thing, ThingList, Things } from '../../core/things/things';
import { News } from '../../core/news/news.service';
import { Flash, FlashPlace } from '../../core/ui/flash';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { VoiceControlService } from '../../core/voice/voice-control.service';
import { normalizeTranscript } from '../../core/voice/voice-command-matcher';
import { ThingSearch } from './thing-search';
import { Icon } from '../../core/ui/icon';
import { PageError } from '../../core/ui/page-error';

const LIST = '/configurations';
/** The parts where the person has been asked to name a thing. */
const ASKS_A_THING = ['add', 'which', 'missing'];

interface Message {
  key: string;
  params?: Record<string, unknown>;
  /** The part of the page that shows it. */
  part: string | null;
}

/** One configuration: what the device looks for, adding and removing (`/configurations/:id`). */
@Component({
  selector: 'app-configuration-page',
  imports: [
    PageError,
    Dictate,
    FlashPlace,
    Icon,
    More,
    Overview,
    Part,
    Parts,
    RouterLink,
    SubscriptionNote,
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
  protected readonly voice = inject(VoiceControlService);
  private readonly unsaved = inject(UnsavedChanges);
  private readonly flash = inject(Flash);
  private readonly news = inject(News);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);
  private readonly focus = injectFocusAfterRender();

  readonly id = input.required<string>();
  protected readonly mostName = MAX_NAME;

  protected readonly parts = viewChild(Parts);
  private readonly part = computed(() => this.parts()?.now()?.id() ?? null);
  private readonly search = viewChild(ThingSearch);

  private readonly things = signal<ThingList | null>(null);
  private readonly models = signal<ReadyModelList | null>(null);
  /** As the service has it: only it knows about the training. */
  private readonly saved = signal<Configuration | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly status = signal<Message | null>(null);
  protected readonly statuses = computed(() => {
    const status = this.status();
    return status ? [status] : [];
  });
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
    const [list, saved, draft] = [this.list(), this.saved(), this.draft.now()];
    if (!list || !saved || !draft) {
      return '';
    }
    // Those that the model learns are named together with the time.
    const unknown = saved.unknown.filter(
      (key) =>
        !saved.training?.things.includes(key) &&
        (draft.things.includes(key) || draft.items.some((i) => i.classKey === key)),
    );
    const { training } = saved;
    return [
      trainingNote({ ...draft, training }, list, this.i18n),
      unknownNote(unknown, list, this.i18n),
    ]
      .filter(Boolean)
      .join(' ');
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
  protected readonly ownLeft = computed(() => this.outside(this.list()?.usable));
  private readonly found = signal<readonly Thing[]>([]);

  protected readonly insideShown = new Paged(this.inside);
  protected readonly leftShown = new Paged(this.left);
  protected readonly ownShown = new Paged(this.ownLeft);
  protected readonly options = new Paged(this.found);

  constructor() {
    // What was done in one part is not said once more in the next one.
    effect(() => {
      const part = this.part();
      if (part !== untracked(this.status)?.part) this.status.set(null);
      if (untracked(this.things)) this.error.set(null);
    });
    // After a reload nobody knows what was asked for, so the question is asked again.
    effect(() => {
      const part = this.part();
      const isLost =
        (part === 'missing' && !this.missing()) || (part === 'which' && this.found().length === 0);
      if (isLost) {
        void this.router.navigate([], {
          queryParams: { part: 'add' },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      }
    });
    const stop = this.voice.setPageHandler((said) => this.hear(said));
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
      const other = this.draft.now();
      // Opening this one would put it in the place of the other one, with all that is not saved.
      if (configuration && other && other.id !== configuration.id) {
        if (!(await this.unsaved.settle({ here: true }))) {
          await this.router.navigate([LIST, other.id ?? DRAFT], { replaceUrl: true });
          return;
        }
      }
      if (configuration) {
        this.saved.set(configuration);
        this.draft.open(configuration);
        const learned = configuration.training?.finishedAt;
        if (learned) {
          this.news.read(configuration.id, learned);
        }
      } else if (!isNew) {
        if (this.draft.now()?.id === this.id()) this.draft.drop();
        this.error.set('common.notFound');
        return;
      }
      this.draft.settle(things);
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
    const several = this.list()!.several(name);
    if (several) {
      this.addAll(several);
    } else if (!only) {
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
    this.status.set({ key: 'configuration.added', params: { name: thing.name }, part: 'add' });
    this.search()?.clear();
    this.open('add');
  }

  /** "Додай чашку і ключі." */
  private addAll(things: readonly Thing[]): void {
    const names = (of: readonly Thing[]) => of.map((t) => t.name).join(', ');
    const fresh = this.outside(things);
    if (fresh.length === 0) {
      this.status.set({
        key: 'configuration.alreadyAll',
        params: { names: names(things) },
        part: this.part(),
      });
      this.search()?.clear();
      return;
    }
    for (const thing of fresh) this.draft.add(thing);
    this.flash.clear();
    const known = things.filter((t) => !fresh.includes(t));
    this.status.set({
      key: known.length > 0 ? 'configuration.addedSome' : 'configuration.added',
      params: { name: names(fresh), names: names(known) },
      part: 'add',
    });
    this.search()?.clear();
    this.open('add');
  }

  protected remove(thing: Thing): void {
    this.draft.remove(thing);
    this.tellRemoved(thing.name);
  }

  private tellRemoved(name: string): void {
    this.flash.clear();
    this.status.set({ key: 'configuration.removed', params: { name }, part: this.part() });
    // The pressed button is gone.
    this.focus(this.inside().length > 0 ? '.inside button' : '#things-title');
  }

  protected async rename(event: Event, name: string): Promise<void> {
    event.preventDefault();
    if (!name.trim()) {
      this.error.set('devicesErrors.InvalidConfigurationName');
      return;
    }
    const before = this.draft.now()!.name;
    this.draft.rename(name.trim());
    if (this.draft.now()?.id) {
      // A name that was refused is not the name.
      if (!(await this.save())) this.draft.rename(before);
    } else {
      this.open(null);
    }
  }

  protected async save(): Promise<boolean> {
    return this.run(async () => {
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
      const stays = this.id() === saved.id;
      this.flash.show('configuration.saved', undefined, { here: stays });
      if (stays) {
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
    const own = `${LIST}/${this.draft.now()?.id ?? DRAFT}`;
    // The draft outlives the way to the payment, without which it cannot be saved.
    if (!this.draft.changed() || /^\/(items|billing)/.test(url) || url.split(/[?#]/)[0] === own) {
      return true;
    }
    let may = false;
    await this.run(async () => {
      may = await this.unsaved.settle();
    });
    return may;
  }

  private tellItIsHere({ name }: Thing): void {
    this.status.set({ key: 'configuration.already', params: { name }, part: this.part() });
    this.search()?.clear();
  }

  private outside(things: readonly Thing[] | undefined): Thing[] {
    return things?.filter((t) => !this.draft.has(t)) ?? [];
  }

  /** What changes on the screen is said by itself, so there is nothing to answer then. */
  private hear(said: string): string | null {
    const command = this.commands.of(said);
    const list = this.list();
    if (!list || this.busy()) {
      return null;
    }
    if (!command) {
      const part = this.parts()?.now()?.id();
      if (part !== 'name' && this.commands.saveRequested(said)) {
        if (!this.draft.changed()) return this.i18n.translate('configuration.nothingToSave');
        void this.save();
        return '';
      }
      // The page has asked which thing to add, so its name alone is the answer.
      if (part && ASKS_A_THING.includes(part) && list.find(said).length > 0) {
        this.look(said);
        return '';
      }
      if (part && part !== 'things') return null;
      if (this.commands.listRequested(said)) {
        const names = this.inside()
          .map((t) => t.name)
          .join(', ');
        return names
          ? this.i18n.translate('configuration.allThings', { names })
          : this.i18n.translate('configuration.nothing');
      }
      if (this.commands.continueRequested(said) && this.draft.now()?.id && !this.draft.changed()) {
        void this.router.navigate(['/device'], {
          queryParams: { configuration: this.draft.now()?.id },
        });
        return '';
      }
      return this.answer(said, list, true);
    }
    const { what, name } = command;
    if (what === 'ask') {
      return name ? this.answer(name, list) : null;
    }
    if (what === 'add') {
      if (this.means('ownThing', name)) {
        // The thing that was looked for keeps its name, and the new one its way back here.
        const missing = this.part() === 'missing' ? { name: this.missing(), part: 'kind' } : {};
        void this.router.navigate(['/items/new'], { queryParams: { ...missing, for: this.id() } });
        return '';
      }
      if (name && !this.means('anyThing', name)) {
        this.look(name);
      } else if (this.asked) {
        this.add(this.asked);
      } else {
        this.open('add');
      }
      return '';
    }
    const several = list.several(name, (t) => this.draft.has(t));
    if (several) {
      for (const one of several) this.draft.remove(one);
      this.tellRemoved(several.map((t) => t.name).join(', '));
      return '';
    }
    const [thing, ...others] = list.find(name).filter((t) => this.draft.has(t));
    if (!thing) {
      // Deleting it is asked about on its own screen, so nothing is lost by a wrong word.
      const itself = this.draft.now()!.name;
      if (this.means('itself', name) || name === normalizeTranscript(itself)) {
        this.open('delete');
        return '';
      }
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

  /** The words that stand for something of the page and not for a thing by its name. */
  private means(what: 'itself' | 'anyThing' | 'ownThing', name: string): boolean {
    const words = this.i18n.translateObject('configuration.' + what) as string[];
    return words.includes(name);
  }

  private answer(name: string, list: ThingList, bare = false): string | null {
    const found = list.find(name);
    if (bare && !found.length) return null;
    const thing = found.find((t) => this.draft.has(t)) ?? found[0];
    this.asked = thing && !this.draft.has(thing) && found.length === 1 ? thing : null;
    if (thing && !this.draft.has(thing) && found.length > 1) {
      return this.i18n.translate('configuration.whichToAdd', {
        names: found.map((t) => t.name).join(', '),
      });
    }
    const key = !thing
      ? 'configuration.noThing'
      : this.asked
        ? 'configuration.canAdd'
        : 'configuration.present';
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
