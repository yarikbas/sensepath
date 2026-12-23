import { Injectable, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { BillingApi } from '../billing/billing-api';
import { CatalogApi } from '../catalog/catalog-api';
import { DevicesApi } from '../devices/devices-api';
import { PAGES, PageId } from './questions';

/** What to do next: `step` is a text under `assistant.next`, `page` a title under `pages`. */
export interface Advice {
  step: string;
  page: string | null;
  path: string | null;
  /** The dataset or the item the advice is about. */
  name?: string;
}

const MOST_DATASETS = 100;

/**
 * Looks at what the person has already done and names the one next step on the way to a device
 * that knows their things: package, device, own items.
 */
@Injectable({ providedIn: 'root' })
export class NextStep {
  private readonly auth = inject(AuthService);
  private readonly billing = inject(BillingApi);
  private readonly devices = inject(DevicesApi);
  private readonly catalog = inject(CatalogApi);

  async find(): Promise<Advice> {
    if (!this.auth.isAuthenticated()) {
      return advice('guest', 'register');
    }
    const [account, packages, models, devices, datasets] = await Promise.all([
      orNull(this.billing.account()),
      orNull(this.devices.packages()),
      orNull(this.devices.models()),
      orNull(this.devices.devices()),
      orNull(this.catalog.listDatasets({ pageSize: MOST_DATASETS })),
    ]);
    const unknown: Advice = { step: 'unknown', page: null, path: null };

    if (account?.status === 'expired') {
      return advice('expired', 'billing');
    }
    const returned = datasets?.items.find((d) => d.returned);
    if (returned) {
      return aboutDataset('returned', returned);
    }

    if (!packages) {
      return unknown;
    }
    if (!packages.some((p) => p.status === 'Ready')) {
      if (packages.some((p) => p.status === 'Requested')) {
        return advice('building', 'packages');
      }
      return models?.length === 0 ? advice('model', 'starter') : advice('package', 'packages');
    }

    if (!devices) {
      return unknown;
    }
    const active = devices.filter((d) => !d.revoked);
    if (active.length === 0) {
      return advice('device', 'devices');
    }
    if (!active.some((d) => d.installedPackageId)) {
      return advice('install', 'devices');
    }

    if (!datasets) {
      return unknown;
    }
    const items = datasets.items.filter((d) => d.kind === 'personal');
    const unfinished = items.find((d) => d.status === 'Draft');
    if (unfinished) {
      return aboutDataset('finishItem', unfinished);
    }
    return items.length === 0 ? advice('item', 'datasetNew') : advice('done', 'settings');
  }
}

function advice(step: string, page: PageId): Advice {
  return { step, page, path: PAGES[page] };
}

function aboutDataset(step: string, { id, name }: { id: string; name: string }): Advice {
  return { step, name, page: 'dataset', path: `/datasets/${id}` };
}

function orNull<T>(answer: Promise<T>): Promise<T | null> {
  return answer.catch(() => null);
}
