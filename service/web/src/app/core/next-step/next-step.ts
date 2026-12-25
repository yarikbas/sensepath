import { Injectable, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { BillingApi } from '../billing/billing-api';
import { CatalogApi } from '../catalog/catalog-api';
import { DatasetSummary, MIN_PERSONAL_PHOTOS } from '../catalog/catalog.models';
import { behind } from '../devices/behind';
import { newestPackage } from '../devices/device-model';
import { DevicesApi } from '../devices/devices-api';
import { lateDevices } from '../devices/late';
import { TrainingApi } from '../training/training-api';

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
  | 'update'
  | 'newer'
  | 'refused'
  | 'item'
  | 'dataset'
  | 'train'
  | 'fill'
  | 'label'
  | 'helped'
  | 'annotate'
  | 'answer'
  | 'check'
  | 'publish'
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
  /** May name the part of the page: `/devices?part=pair`. */
  path: string | null;
  /** The dataset or the item the advice is about. */
  name?: string;
  /** How many photos the item still needs, or how many datasets or models wait for an admin. */
  count?: number;
}

const UNKNOWN: Advice = { step: 'unknown', page: null, path: null };
const EXPIRED = advice('expired', 'billing', '/billing?part=pay');

const MOST_DATASETS = 100;

/**
 * Looks at what the person has already done and names the one next step in the current mode of the
 * site. With a device it is the way to a device that knows their things: package, device, own items;
 * for a helper the way to a trained model; staff are sent to their work.
 */
@Injectable({ providedIn: 'root' })
export class NextStep {
  private readonly auth = inject(AuthService);
  private readonly billing = inject(BillingApi);
  private readonly devices = inject(DevicesApi);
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
        return this.forAdmin();
      default:
        return UNKNOWN;
    }
  }

  private async withDevice(): Promise<Advice> {
    const [account, packages, models, devices, items, config, own, deliveries] = await Promise.all([
      orNull(this.billing.account()),
      orNull(this.devices.packages()),
      orNull(this.devices.models()),
      orNull(this.devices.devices()),
      orNull(this.catalog.listDatasets({ kind: 'personal', pageSize: MOST_DATASETS })),
      orNull(this.devices.config()),
      orNull(this.devices.personalItems()),
      orNull(this.devices.deliveries()),
    ]);

    if (account?.status === 'expired') {
      return EXPIRED;
    }

    if (!packages) {
      return UNKNOWN;
    }
    if (!packages.some((p) => p.status === 'Ready')) {
      if (packages.some((p) => p.status === 'Requested')) {
        return advice('building', 'packages', '/packages?part=list');
      }
      return models?.length === 0
        ? advice('model', 'support', '/support')
        : advice('package', 'community', '/device/community');
    }

    if (!devices) {
      return UNKNOWN;
    }
    const active = devices.filter((d) => !d.revoked);
    if (active.length === 0) {
      return advice('device', 'devices', '/devices?part=pair');
    }
    if (!active.some((d) => d.installedPackageId)) {
      return advice('install', 'devices', '/devices?part=list');
    }

    if (!items) {
      return UNKNOWN;
    }
    const unfinished = items.items.find((d) => d.status === 'Draft');
    if (unfinished) {
      return this.finishItem(unfinished);
    }
    if (!models || !config || !own || !deliveries) {
      return UNKNOWN;
    }
    const missing = behind({ models, packages, configVersion: config.version }, own);
    if (missing) {
      return missing.model
        ? advice('newer', 'community', '/device/community')
        : advice('update', 'items', '/device/model/items?part=update');
    }
    const newest = newestPackage(models, packages);
    // With several devices one may lie unused in a drawer.
    if (newest && !active.some((d) => d.installedPackageId === newest.id)) {
      if (lateDevices(newest, active, deliveries).some((l) => l.refused)) {
        return advice('refused', 'items', '/device/model/items?part=update');
      }
      return newest.status === 'Requested'
        ? advice('building', 'packages', '/packages?part=list')
        : advice('install', 'devices', '/devices?part=list');
    }
    return items.items.length === 0
      ? advice('item', 'itemNew', '/datasets/new')
      : advice('done', 'items', '/device/model/items');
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
      return advice('dataset', 'starter', '/datasets/starter');
    }
    const returned = own.find((d) => d.returned);
    if (returned) {
      return aboutDataset('returned', returned);
    }
    if (jobs?.length === 0 && own.some((d) => d.status === 'Ready')) {
      return advice('train', 'training', '/training');
    }
    const labeling = own.find((d) => d.status === 'Labeling');
    if (labeling) {
      return aboutDataset('label', labeling);
    }
    const draft = own.find((d) => d.status === 'Draft');
    return draft ? aboutDataset('fill', draft) : advice('helped', 'models', '/models');
  }

  /** People wait for an admin twice: with their labels and with the model they trained. */
  private async forAdmin(): Promise<Advice> {
    const [queue, waiting] = await Promise.all([
      orNull(this.catalog.reviewQueue()),
      orNull(this.training.waitingModels()),
    ]);
    if (queue?.length) {
      return { ...advice('check', 'reviewQueue', '/review'), count: queue.length };
    }
    if (!queue || waiting === null) {
      return UNKNOWN;
    }
    return waiting > 0
      ? { ...advice('publish', 'models', '/models'), count: waiting }
      : { step: 'quiet', page: null, path: null };
  }

  private async finishItem(item: DatasetSummary): Promise<Advice> {
    const photos = await orNull(this.catalog.listImages(item.id));
    if (!photos) {
      return UNKNOWN;
    }
    const fit = photos.filter((p) => p.status !== 'Rejected').length;
    const count = Math.max(0, MIN_PERSONAL_PHOTOS - fit);
    return { ...aboutDataset(count > 0 ? 'photos' : 'finish', item), page: 'item', count };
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
