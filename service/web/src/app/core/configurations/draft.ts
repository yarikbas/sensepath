import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { DevicesApi } from '../devices/devices-api';
import { Configuration, SaveConfiguration } from '../devices/devices.models';
import { Thing, ThingList } from '../things/things';
import { DRAFT } from './address';

/** A configuration as the person is changing it. */
export interface Draft extends SaveConfiguration {
  /** `null`: it has never been saved. */
  id: string | null;
}

interface Kept {
  owner: string;
  draft: Draft;
  /** What the service has; `null` for a new one. */
  saved: SaveConfiguration | null;
}

const KEY = 'sensepath.configuration';

/**
 * The configuration that is open. It outlives its page: the person goes away to take photos of a
 * thing and comes back with it, or loads the page again. Nothing is sent before they save it.
 */
@Injectable({ providedIn: 'root' })
export class ConfigurationDraft {
  private readonly api = inject(DevicesApi);
  private readonly auth = inject(AuthService);

  private readonly kept = signal<Kept | null>(load());

  /** Somebody else may have signed in on this computer. */
  private readonly mine = computed(() => {
    const kept = this.kept();
    return kept && kept.owner === this.auth.user()?.id ? kept : null;
  });

  readonly now = computed(() => this.mine()?.draft ?? null);
  readonly changed = computed(() => {
    const kept = this.mine();
    return kept !== null && (!kept.saved || !isSame(kept.draft, kept.saved));
  });

  /** The configuration with this address, if it is the one that is open. */
  at(address: string | undefined): Draft | null {
    const draft = this.now();
    return draft && (draft.id ?? DRAFT) === address ? draft : null;
  }

  begin(name: string, modelId: string, things: readonly string[]): void {
    this.keep({ id: null, name, modelId, things: [...things], items: [] }, null);
  }

  /** What has been changed here and not saved yet stays. */
  open(configuration: Configuration): void {
    const theirs = savedOf(configuration);
    const kept = this.mine();
    if (kept?.saved && kept.draft.id === configuration.id && this.changed()) {
      if (kept.saved.changedFrom !== theirs.changedFrom) {
        this.keep({ id: configuration.id, ...merged(kept.draft, kept.saved, theirs) }, theirs);
      }
      return;
    }
    this.keep({ id: configuration.id, ...theirs }, theirs);
  }

  /** By now the catalogue may have what the person only wanted, and a thing may have been deleted elsewhere. */
  settle(list: ThingList): void {
    const kept = this.mine();
    if (kept) {
      this.keep(settled(kept.draft, list), kept.saved && settled(kept.saved, list));
    }
  }

  has(thing: Thing): boolean {
    const draft = this.now();
    return thing.id
      ? !!draft?.items.some((i) => i.itemId === thing.id)
      : !!draft?.things.includes(thing.key);
  }

  add(thing: Thing): void {
    if (this.has(thing)) {
      return;
    }
    this.change((d) =>
      thing.id
        ? { ...d, items: [...d.items, { itemId: thing.id, classKey: thing.key }] }
        : { ...d, things: [...d.things, thing.key] },
    );
  }

  remove(thing: Thing): void {
    this.change((d) => ({
      ...d,
      things: thing.id ? d.things : d.things.filter((key) => key !== thing.key),
      items: d.items.filter((i) => i.itemId !== thing.id),
    }));
  }

  rename(name: string): void {
    this.change((d) => ({ ...d, name }));
  }

  async save(again = true): Promise<Configuration> {
    const sent = this.now()!;
    const { id, ...body } = sent;
    let saved: Configuration;
    try {
      saved = await (id
        ? this.api.changeConfiguration(id, body)
        : this.api.createConfiguration(body));
    } catch (e) {
      // Another window or the site itself has changed it meanwhile: both changes are wanted.
      const theirs =
        again && isStale(e) && (await this.api.configurations()).find((c) => c.id === id);
      if (!theirs) throw e;
      this.open(theirs);
      return this.save(false);
    }
    const now = this.now();
    this.kept.set(null);
    this.open(saved);
    // What the person has changed while it was on its way is not lost.
    if (now && now !== sent && now.id === id) {
      const base = this.mine()!.saved;
      this.keep({ ...now, id: saved.id, changedFrom: base?.changedFrom }, base);
    }
    return saved;
  }

  drop(): void {
    this.kept.set(null);
    store(null);
  }

  private change(how: (draft: Draft) => Draft): void {
    const kept = this.mine();
    if (kept) {
      this.keep(how(kept.draft), kept.saved);
    }
  }

  private keep(draft: Draft, saved: SaveConfiguration | null): void {
    const kept = { owner: this.auth.user()?.id ?? '', draft, saved };
    this.kept.set(kept);
    store(kept);
  }
}

function savedOf({ name, modelId, things, items, updatedAt }: Configuration): SaveConfiguration {
  return { name, modelId, things, items, changedFrom: updatedAt };
}

/** What the person has changed in `base` is changed in `theirs` too. */
function merged(
  mine: SaveConfiguration,
  base: SaveConfiguration,
  theirs: SaveConfiguration,
): SaveConfiguration {
  const both = <T>(of: (c: SaveConfiguration) => readonly T[], key: (t: T) => string): T[] => {
    const [now, before] = [mine, base].map((c) => new Set(of(c).map(key)));
    const stay = of(theirs).filter((t) => now.has(key(t)) || !before.has(key(t)));
    const there = new Set(stay.map(key));
    return [...stay, ...of(mine).filter((t) => !before.has(key(t)) && !there.has(key(t)))];
  };
  return {
    ...theirs,
    name: mine.name === base.name ? theirs.name : mine.name,
    modelId: mine.modelId === base.modelId ? theirs.modelId : mine.modelId,
    things: both(
      (c) => c.things,
      (key) => key,
    ),
    items: both(
      (c) => c.items,
      (i) => i.itemId,
    ),
  };
}

function settled<T extends SaveConfiguration>(configuration: T, { own }: ThingList): T {
  const stateOf = new Map(own.map((t) => [t.id, t]));
  const items = configuration.items.map((i) => ({ i, thing: stateOf.get(i.itemId) }));
  const collected = items.flatMap(({ thing }) => (thing?.state === 'collected' ? thing.key : []));
  return {
    ...configuration,
    things: [...new Set([...configuration.things, ...collected])],
    items: items.filter(({ thing }) => thing && thing.state !== 'collected').map(({ i }) => i),
  };
}

function isStale(e: unknown): boolean {
  return e instanceof HttpErrorResponse && e.error?.code === 'ConfigurationChanged';
}

/** The order in which things were added means nothing. */
function isSame(a: SaveConfiguration, b: SaveConfiguration): boolean {
  const keys = (c: SaveConfiguration) =>
    [c.name, c.modelId, ...[...c.things].sort(), ...c.items.map((i) => i.itemId).sort()].join('\n');
  return keys(a) === keys(b);
}

/** Without the storage of the browser only a reload of the page loses the changes. */
function load(): Kept | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Kept | null;
  } catch {
    return null;
  }
}

function store(kept: Kept | null): void {
  try {
    if (kept) {
      sessionStorage.setItem(KEY, JSON.stringify(kept));
    } else {
      sessionStorage.removeItem(KEY);
    }
  } catch {
    // see load()
  }
}
