import { Injectable, inject } from '@angular/core';
import { canOpen } from '../auth/access';
import { AuthService } from '../auth/auth.service';
import { CatalogApi } from '../catalog/catalog-api';
import { MIN_PERSONAL_PHOTOS } from '../catalog/catalog.models';
import { DevicesApi } from '../devices/devices-api';

/** `key` is under `nextStep.` in the language file. */
export interface Step {
  key: 'pair' | 'package' | 'photos' | 'finish';
  link: string[];
  params?: Record<string, unknown>;
}

/** The one thing a person has to do next, so that they need not look for it in the menu. */
@Injectable({ providedIn: 'root' })
export class NextStep {
  private readonly auth = inject(AuthService);
  private readonly devices = inject(DevicesApi);
  private readonly catalog = inject(CatalogApi);

  /** Null when nothing waits, and when it is not known: a wrong hint is worse than none. */
  async find(): Promise<Step | null> {
    // Every step belongs to the mode for a device; in the others its page would not open.
    if (!canOpen(this.auth, 'devices')) {
      return null;
    }
    try {
      const [devices, packages, datasets] = await Promise.all([
        this.devices.devices(),
        this.devices.packages(),
        this.catalog.listDatasets({ status: 'Draft', sort: '-updatedAt' }),
      ]);
      if (devices.every((d) => d.revoked)) {
        return { key: 'pair', link: ['/devices'] };
      }
      if (packages.length === 0) {
        return { key: 'package', link: ['/packages'] };
      }
      const thing = datasets.items.find((d) => d.kind === 'personal');
      if (!thing) {
        return null;
      }
      const photos = await this.catalog.listImages(thing.id);
      const fit = photos.filter((p) => p.status !== 'Rejected').length;
      const count = Math.max(0, MIN_PERSONAL_PHOTOS - fit);
      return {
        key: count > 0 ? 'photos' : 'finish',
        link: ['/datasets', thing.id],
        params: { name: thing.name, count },
      };
    } catch {
      return null;
    }
  }
}
