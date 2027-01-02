import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { CatalogApi } from '../catalog/catalog-api';
import { DatasetSummary, ObjectClass } from '../catalog/catalog.models';
import { normalizeTranscript } from '../voice/voice-command-matcher';
import { sameWord } from './same-word';

/**
 * `catalogue`: the site has photos of it already. The others belong to the person: `any` thing of a
 * kind, one thing whose photos are `unfinished`, one that is `ready`, or any thing of a kind that the
 * catalogue has `collected` since: the one from the catalogue has taken its place.
 */
export type ThingState = 'catalogue' | 'any' | 'unfinished' | 'ready' | 'collected';

/** What a device can look for. */
export interface Thing {
  /** The class by which models know it. Two own things may be of one class. */
  key: string;
  name: string;
  /** Of an own thing. */
  id: string | null;
  state: ThingState;
  /** A link to a photo of an own thing. */
  photo?: string;
}

/** Words of the language around the name of a thing (`things.words` in the language files). */
export interface ThingWords {
  /** "чи є у вас …": they say nothing about the thing. */
  skip: readonly string[];
  /** "мій", "моя": the catalogue has no such words. */
  mine: readonly string[];
  /** "ключі від дачі", "чохол для телефона": what comes after them is another thing. */
  of: readonly string[];
  /** "чашку і ключі": they stand between two things. */
  and: readonly string[];
  /** Class key → other names of the thing. */
  alike: Readonly<Record<string, readonly string[]>>;
}

const MOST = 100;
/** The longest name of an own thing. */
export const MAX_NAME = 60;
/** The longest class key of the catalog service. */
const MAX_KEY = 50;

/** The catalogue and the own things of the person, found by how people call them. */
export class ThingList {
  constructor(
    readonly catalogue: readonly Thing[],
    readonly own: readonly Thing[],
    private readonly words: ThingWords,
    private readonly names: ReadonlyMap<string, string>,
  ) {}

  /** The same list for a configuration: a ready model may know things that are not in the catalogue. */
  with(model: { labels: readonly string[]; classNames?: Record<string, string> }): ThingList {
    const names = new Map([...Object.entries(model.classNames ?? {}), ...this.names]);
    const more = model.labels
      .filter((key) => !this.catalogue.some((t) => t.key === key))
      .map((key): Thing => ({ key, name: names.get(key) ?? key, id: null, state: 'catalogue' }));
    return new ThingList([...this.catalogue, ...more], this.own, this.words, names);
  }

  /** The own things that can go to a configuration. */
  get usable(): Thing[] {
    return this.own.filter((t) => t.state !== 'collected');
  }

  /** An unknown key (somebody else's class) stays as it is. */
  nameOf(key: string): string {
    return this.names.get(key) ?? key;
  }

  /** What the person may have meant, the best first: "парасолю", "чи є у вас парасоля?". */
  find(said: string): Thing[] {
    return [...this.inOwn(said), ...this.inCatalogue(said)];
  }

  /** "чашку і ключі": each of them when every name fits one thing only; null when it is not such a list. */
  several(said: string, fits: (thing: Thing) => boolean = () => true): Thing[] | null {
    const names = said
      .split(',')
      .flatMap((part) => {
        const groups: string[][] = [[]];
        for (const word of this.split(part)) {
          if (this.words.and.includes(word)) groups.push([]);
          else groups.at(-1)!.push(word);
        }
        return groups.map((words) => words.join(' '));
      })
      .filter(Boolean);
    if (names.length < 2 || this.find(said).some(fits)) {
      return null;
    }
    const found = names.map((name) => this.find(name).filter(fits));
    return found.every((things) => things.length === 1) ? found.map(([thing]) => thing) : null;
  }

  inCatalogue(said: string): Thing[] {
    const wanted = this.wordsOf(said).filter((w) => !this.words.mine.includes(w));
    return this.catalogue
      .filter((t) => this.namesOf(t).some((name) => isIn(wanted, name)))
      .sort((a, b) => Number(this.isWhole(b, wanted)) - Number(this.isWhole(a, wanted)));
  }

  /** The own thing that has this very name; two such ones could not be told apart by ear. */
  named(name: string): Thing | undefined {
    const wanted = normalizeTranscript(name);
    return this.own.find((t) => normalizeTranscript(t.name) === wanted);
  }

  /** Own things that are called almost the same: "ключі від авто" and "мої ключі від дачі". */
  like(name: string): Thing[] {
    const head = this.headOf(name).filter((w) => !this.words.mine.includes(w));
    return this.usable.filter((t) => isIn(head, this.headOf(t.name)));
  }

  /** The class of the catalogue to which a thing belongs by its name: "мої ключі від дачі" are keys. */
  kindOf(name: string): Thing | null {
    const head = this.headOf(name);
    const [best] = this.catalogue
      .filter((t) => [t.name, ...this.alike(t)].some((n) => isIn(this.headOf(n), head)))
      .sort((a, b) => this.fit(b, name) - this.fit(a, name));
    return best ?? null;
  }

  private inOwn(said: string): Thing[] {
    const all = this.wordsOf(said);
    const wanted = all.filter((w) => !this.words.mine.includes(w));
    const found = (words: string[]) => this.usable.filter((t) => isIn(words, this.split(t.name)));
    const exact = found(all);
    return exact.length > 0 ? exact : found(wanted);
  }

  private wordsOf(said: string): string[] {
    return this.split(said).filter((w) => !this.words.skip.includes(w));
  }

  /** The words before "від", "для" and the like: only they name the thing itself. */
  private headOf(name: string): string[] {
    const words = this.split(name);
    const end = words.findIndex((w, i) => i > 0 && this.words.of.includes(w));
    return this.wordsOf((end < 0 ? words : words.slice(0, end)).join(' '));
  }

  private fit(thing: Thing, name: string): number {
    const words = this.split(name);
    return this.split(thing.name).filter((w) => words.some((n) => sameWord(n, w))).length;
  }

  private isWhole(thing: Thing, wanted: readonly string[]): boolean {
    return this.namesOf(thing).some((name) => name.length === wanted.length && isIn(wanted, name));
  }

  private namesOf(thing: Thing): string[][] {
    return [thing.name, ...this.alike(thing)].map((name) => this.split(name));
  }

  private alike({ key }: Thing): readonly string[] {
    return this.words.alike[key] ?? [];
  }

  private split(text: string): string[] {
    return normalizeTranscript(text).split(' ').filter(Boolean);
  }
}

/** Every one of the words is among the others, maybe with another ending. */
function isIn(words: readonly string[], others: readonly string[]): boolean {
  return words.length > 0 && words.every((w) => others.some((o) => sameWord(w, o)));
}

@Injectable({ providedIn: 'root' })
export class Things {
  private readonly api = inject(CatalogApi);
  private readonly i18n = inject(TranslocoService);

  async load(): Promise<ThingList> {
    const [classes, personal, wanted] = await Promise.all([
      this.api.listClasses(),
      this.every('personal'),
      this.every('wanted'),
    ]);
    const lang = this.i18n.getActiveLang();
    const byName = (a: Thing, b: Thing) => a.name.localeCompare(b.name, lang, { numeric: true });
    const catalogue = classes
      .filter((c) => c.library)
      .map(({ key, name }): Thing => ({ key, name, id: null, state: 'catalogue' }));
    const keys = new Map(classes.map((c) => [c.id, c.key]));
    const own = [...personal, ...wanted].map((d) => ownThing(d, keys));
    return new ThingList(
      catalogue.sort(byName),
      own.sort(byName),
      this.i18n.translateObject('things.words') as unknown as ThingWords,
      new Map(classes.map((c) => [c.key, c.name])),
    );
  }

  /**
   * A new own thing. One thing of a kind that models know is compared with its photos, so it takes
   * the class of the catalogue; anything else gets a class of its own.
   */
  async create(name: string, any: boolean, list: ThingList): Promise<Thing> {
    const classes = await this.api.listClasses();
    const kind = any ? null : list.kindOf(name);
    const known = kind && classes.find((c) => c.library && c.key === kind.key);
    const ofIt = known ?? (await this.ownClass(name, classes));
    const { id } = await this.api.createDataset({
      name,
      description: null,
      classIds: [ofIt.id],
      kind: any ? 'wanted' : 'personal',
    });
    return { id, name, key: ofIt.key, state: any ? 'any' : 'unfinished' };
  }

  /** The service gives them a page at a time. */
  private async every(kind: 'personal' | 'wanted'): Promise<DatasetSummary[]> {
    const items: DatasetSummary[] = [];
    for (let page = 1; ; page++) {
      const got = await this.api.listDatasets({ kind, page, pageSize: MOST });
      items.push(...got.items);
      if (got.items.length < MOST || items.length >= got.total) {
        return items;
      }
    }
  }

  private async ownClass(name: string, classes: readonly ObjectClass[]): Promise<ObjectClass> {
    const base = this.keyOf(name, classes);
    // Two names may be written alike in latin letters; each thing still has a class of its own.
    for (let number = 1; ; number++) {
      const tail = number === 1 ? '' : `-${number}`;
      const key = base.slice(0, MAX_KEY - tail.length) + tail;
      const taken = classes.find((c) => c.key === key);
      if (!taken) {
        return this.api.createClass({ key, name });
      }
      if (!taken.library && normalizeTranscript(taken.name) === normalizeTranscript(name)) {
        return taken;
      }
    }
  }

  /** "Мій гаманець" → "mii-hamanets": people do not have to invent it. */
  private keyOf(name: string, classes: readonly ObjectClass[]): string {
    const latin = this.i18n.translateObject('latin') as Record<string, string>;
    const key = [...name.toLocaleLowerCase()]
      .map((c) => latin[c] ?? c)
      .join('')
      .replace(/['’ʼ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, MAX_KEY - OWN.length)
      .replace(/^-+|-+$/g, '');
    const isTaken = classes.some((c) => c.library && c.key === key);
    return key && !isTaken ? key : `${key}${OWN}`.replace(/^-/, '');
  }
}

/** Added to a key that would be empty or that the catalogue has already. */
const OWN = '-own';

function ownThing(dataset: DatasetSummary, keys: ReadonlyMap<string, string>): Thing {
  const { id, name, kind, status, classIds, cover } = dataset;
  const isReady = status === 'Ready';
  return {
    id,
    name,
    key: keys.get(classIds?.[0] ?? '') ?? '',
    ...(cover && { photo: cover }),
    state: kind === 'wanted' ? (isReady ? 'collected' : 'any') : isReady ? 'ready' : 'unfinished',
  };
}
