import { Injectable, inject } from '@angular/core';
import { Role } from '../auth/auth.models';
import { AuthService } from '../auth/auth.service';
import { BillingApi } from '../billing/billing-api';
import { CatalogApi } from '../catalog/catalog-api';
import { DatasetSummary, MIN_PERSONAL_PHOTOS } from '../catalog/catalog.models';
import { DevicesApi } from '../devices/devices-api';

export type Step =
  | 'guest'
  | 'expired'
  | 'returned'
  | 'model'
  | 'package'
  | 'building'
  | 'device'
  | 'install'
  | 'photos'
  | 'finish'
  | 'item'
  | 'data'
  | 'continue'
  | 'train'
  | 'queue'
  | 'done'
  | 'unknown';

/**
 * What to do next. `step` has a sentence under `assistant.next` and, when there is something to
 * press, a button under `nextStep`; `page` is a title under `pages`.
 */
export interface Advice {
  step: Step;
  page: string | null;
  path: string | null;
  /** The dataset or the item the advice is about. */
  name?: string;
  /** How many photos the item still needs. */
  count?: number;
}

const UNKNOWN: Advice = { step: 'unknown', page: null, path: null };

const MOST_DATASETS = 100;

/** Staff have no own steps, only work that waits. */
const QUEUES: Partial<Record<Role, Advice>> = {
  annotator: advice('queue', 'labeling', '/labeling'),
  support: advice('queue', 'supportQueue', '/support-queue'),
  admin: advice('queue', 'reviewQueue', '/review'),
};

/**
 * Looks at what the person has already done and names the one next step in the current mode. For
 * the owner of a device: package, device, own items; for a helper: photos, then training.
 */
@Injectable({ providedIn: 'root' })
export class NextStep {
  private readonly auth = inject(AuthService);
  private readonly billing = inject(BillingApi);
  private readonly devices = inject(DevicesApi);
  private readonly catalog = inject(CatalogApi);

  async find(): Promise<Advice> {
    if (!this.auth.isAuthenticated()) {
      return advice('guest', 'register', '/register');
    }
    const mode = this.auth.mode();
    const queue = mode && QUEUES[mode];
    if (queue) {
      return queue;
    }
    const account = await orNull(this.billing.account());
    if (account?.status === 'expired') {
      return advice('expired', 'billing', '/billing');
    }
    return mode === 'helper' ? this.forHelper() : this.forDevice();
  }

  private async forHelper(): Promise<Advice> {
    const datasets = await orNull(this.catalog.listDatasets({ pageSize: MOST_DATASETS }));
    if (!datasets) {
      return UNKNOWN;
    }
    const returned = datasets.items.find((d) => d.returned);
    if (returned) {
      return aboutDataset('returned', returned);
    }
    const own = datasets.items.filter((d) => d.kind !== 'personal');
    if (own.length === 0) {
      return advice('data', 'starter', '/datasets/starter');
    }
    return own.some((d) => d.status === 'Ready')
      ? advice('train', 'training', '/training')
      : advice('continue', 'datasets', '/datasets');
  }

  private async forDevice(): Promise<Advice> {
    const [packages, models, devices, datasets] = await Promise.all([
      orNull(this.devices.packages()),
      orNull(this.devices.models()),
      orNull(this.devices.devices()),
      orNull(this.catalog.listDatasets({ pageSize: MOST_DATASETS })),
    ]);
    if (!packages) {
      return UNKNOWN;
    }
    if (!packages.some((p) => p.status === 'Ready')) {
      if (packages.some((p) => p.status === 'Requested')) {
        return advice('building', 'packages', '/packages');
      }
      return models?.length === 0
        ? advice('model', 'mode', '/settings/mode')
        : advice('package', 'community', '/device/community');
    }

    if (!devices) {
      return UNKNOWN;
    }
    const active = devices.filter((d) => !d.revoked);
    if (active.length === 0) {
      return advice('device', 'devices', '/devices');
    }
    if (!active.some((d) => d.installedPackageId)) {
      return advice('install', 'devices', '/devices');
    }

    if (!datasets) {
      return UNKNOWN;
    }
    const items = datasets.items.filter((d) => d.kind === 'personal');
    const unfinished = items.find((d) => d.status === 'Draft');
    if (unfinished) {
      return this.finishItem(unfinished);
    }
    return items.length === 0
      ? advice('item', 'itemNew', '/datasets/new')
      : advice('done', 'items', '/device/model/items');
  }

  private async finishItem(item: DatasetSummary): Promise<Advice> {
    const photos = await orNull(this.catalog.listImages(item.id));
    if (!photos) {
      return UNKNOWN;
    }
    const fit = photos.filter((p) => p.status !== 'Rejected').length;
    const count = Math.max(0, MIN_PERSONAL_PHOTOS - fit);
    return { ...aboutDataset(count > 0 ? 'photos' : 'finish', item), count };
  }
}

function advice(step: Step, page: string, path: string): Advice {
  return { step, page, path };
}

function aboutDataset(step: Step, { id, name, kind }: DatasetSummary): Advice {
  return { step, name, page: kind === 'personal' ? 'item' : 'dataset', path: `/datasets/${id}` };
}

function orNull<T>(answer: Promise<T>): Promise<T | null> {
  return answer.catch(() => null);
}
