import { Injectable, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { BillingApi } from '../billing/billing-api';
import { CatalogApi } from '../catalog/catalog-api';
import { DatasetSummary, MIN_PERSONAL_PHOTOS } from '../catalog/catalog.models';
import { LoadState, MyDevices, loadedDevices } from '../devices/loaded';
import { TrainingApi } from '../training/training-api';

export type Step =
  | 'guest'
  | 'expired'
  | 'returned'
  | 'configuration'
  | 'device'
  | 'photos'
  | 'finish'
  | 'load'
  | 'waiting'
  | 'behind'
  | 'refused'
  | 'item'
  | 'dataset'
  | 'train'
  | 'retrain'
  | 'fill'
  | 'label'
  | 'helped'
  | 'annotate'
  | 'answer'
  | 'quiet'
  | 'done'
  | 'unknown';

/**
 * What to do next. `step` has a sentence under `assistant.next` and, when there is something to
 * press, a button under `nextStep`; `page` is a title under `pages`.
 */
export interface Advice {
  step: Step;
  page: string | null;
  /** May name the part of the page: `/device?part=connect`. */
  path: string | null;
  /** The dataset or the item the advice is about. */
  name?: string;
  /** How many photos the item still needs, if that is the matter. */
  count?: number;
}

const UNKNOWN: Advice = { step: 'unknown', page: null, path: null };
const EXPIRED = advice('expired', 'billing', '/billing?part=pay');

const MOST_DATASETS = 100;

/** How far a configuration is on its way to a device, the furthest first. */
const AHEAD: readonly LoadState[] = [
  'working',
  'behind',
  'waiting',
  'preparing',
  'refused',
  'failed',
  'empty',
];

/** What is wrong or out of date on the device; it comes before anything still to be added. */
const URGENT: readonly LoadState[] = ['behind', 'waiting', 'preparing', 'refused', 'failed'];

const STEPS = {
  behind: 'behind',
  waiting: 'waiting',
  preparing: 'waiting',
  refused: 'refused',
  failed: 'refused',
} as const;

/**
 * Looks at what the person has already done and names the one next step in the current mode of the
 * site. With a device it is the way to a device that knows their things: package, device, own items;
 * for a helper the way to a trained model; staff are sent to their work.
 */
@Injectable({ providedIn: 'root' })
export class NextStep {
  private readonly auth = inject(AuthService);
  private readonly billing = inject(BillingApi);
  private readonly devices = inject(MyDevices);
  private readonly catalog = inject(CatalogApi);
  private readonly training = inject(TrainingApi);

  async find(): Promise<Advice> {
    if (!this.auth.isAuthenticated()) {
      return advice('guest', 'register', '/register');
    }
    switch (this.auth.mode()) {
      case 'user':
        return this.withDevice();
      case 'helper':
        return this.forHelper();
      case 'annotator':
        return advice('annotate', 'labeling', '/labeling');
      case 'support':
        return advice('answer', 'supportQueue', '/support-queue');
      case 'admin':
        return { step: 'quiet', page: null, path: null };
      default:
        return UNKNOWN;
    }
  }

  private async withDevice(): Promise<Advice> {
    const [account, known, items] = await Promise.all([
      orNull(this.billing.account()),
      orNull(this.devices.load()),
      orNull(this.catalog.listDatasets({ kind: 'personal', pageSize: MOST_DATASETS })),
    ]);

    if (account?.status === 'expired') {
      return EXPIRED;
    }
    if (!known) {
      return UNKNOWN;
    }
    if (known.configurations.length === 0) {
      return advice('configuration', 'configurationNew', '/configurations/new');
    }
    const states = loadedDevices(known).map((d) => d.state);
    if (states.length === 0) {
      return advice('device', 'device', '/device?part=connect');
    }
    if (!items) {
      return UNKNOWN;
    }
    // With several devices one may lie unused in a drawer, so the one that is ahead counts.
    const state = AHEAD.find((s) => states.includes(s))!;
    if (URGENT.includes(state)) {
      return advice(STEPS[state as keyof typeof STEPS], 'device', '/device');
    }
    const unfinished = items.items.find((d) => d.status === 'Draft');
    if (unfinished) {
      return this.finishItem(unfinished);
    }
    if (state === 'empty') {
      return advice('load', 'device', '/device?part=load');
    }
    return items.items.length === 0
      ? advice('item', 'itemNew', '/items/new')
      : advice('done', 'device', '/device');
  }

  private async forHelper(): Promise<Advice> {
    const [account, datasets, jobs] = await Promise.all([
      orNull(this.billing.account()),
      orNull(this.catalog.listDatasets({ kind: 'training', pageSize: MOST_DATASETS })),
      orNull(this.training.jobs()),
    ]);

    if (account?.status === 'expired') {
      return EXPIRED;
    }
    if (!datasets) {
      return UNKNOWN;
    }
    const own = datasets.items;
    if (own.length === 0) {
      return advice('dataset', 'datasetNew', '/datasets/new');
    }
    const returned = own.find((d) => d.returned);
    if (returned) {
      return aboutDataset('returned', returned);
    }
    // A dataset has its model, or one on the way, unless every training of it has failed or was stopped.
    const untrained = jobs
      ? own.find(
          (d) =>
            d.status === 'Ready' &&
            !jobs.some(
              (j) => j.datasetId === d.id && j.status !== 'Failed' && j.status !== 'Cancelled',
            ),
        )
      : undefined;
    if (untrained) {
      const failed = jobs!.some((j) => j.datasetId === untrained.id && j.status === 'Failed');
      return failed
        ? { step: 'retrain', name: untrained.name, page: 'training', path: '/training' }
        : advice('train', 'training', '/training');
    }
    const draft = own.find((d) => d.status === 'Draft');
    if (draft) {
      return aboutDataset('fill', draft);
    }
    const labeling = own.find((d) => d.status === 'Labeling');
    return labeling ? aboutDataset('label', labeling) : advice('helped', 'models', '/models');
  }

  private async finishItem(item: DatasetSummary): Promise<Advice> {
    const photos = await orNull(this.catalog.listImages(item.id));
    if (!photos) {
      return UNKNOWN;
    }
    const fit = photos.filter((p) => p.status !== 'Rejected').length;
    const count = Math.max(0, MIN_PERSONAL_PHOTOS - fit);
    return {
      ...aboutDataset(count > 0 ? 'photos' : 'finish', item),
      page: 'item',
      path: `/items/${item.id}`,
      count,
    };
  }
}

function advice(step: Step, page: string, path: string): Advice {
  return { step, page, path };
}

function aboutDataset(step: Step, { id, name }: { id: string; name: string }): Advice {
  return { step, name, page: 'dataset', path: `/datasets/${id}` };
}

function orNull<T>(answer: Promise<T>): Promise<T | null> {
  return answer.catch(() => null);
}
