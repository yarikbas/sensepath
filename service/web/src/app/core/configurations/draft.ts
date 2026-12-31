import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { DevicesApi } from '../devices/devices-api';
import { Configuration, SaveConfiguration } from '../devices/devices.models';
import { Thing } from '../things/things';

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

  begin(name: string, modelId: string, things: readonly string[]): void {
    this.keep({ id: null, name, modelId, things: [...things], items: [] }, null);
  }

  /** What has been changed here and not saved yet stays. */
  open(configuration: Configuration): void {
    if (this.now()?.id === configuration.id && this.changed()) {
      return;
    }
    const { id, name, modelId, things, items } = configuration;
    this.keep({ id, name, modelId, things, items }, { name, modelId, things, items });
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

  async save(): Promise<Configuration> {
    const sent = this.now()!;
    const { id, ...body } = sent;
    const saved = await (id
      ? this.api.changeConfiguration(id, body)
      : this.api.createConfiguration(body));
    const now = this.now();
    this.kept.set(null);
    this.open(saved);
    // What the person has changed while it was on its way is not lost.
    if (now && now !== sent && now.id === id) {
      this.keep({ ...now, id: saved.id }, this.mine()!.saved);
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
