import { Injectable, inject } from '@angular/core';
import { DevicesApi } from './devices-api';
import { Configuration, Delivery, Device, DevicePackage, PersonalItem } from './devices.models';

/**
 * How far the last loaded configuration is on its way to a device:
 * `empty`: nothing has been loaded; `preparing`: the package is being built; `failed`: it could not be;
 * `waiting`: it is ready and the device takes it when it is on the network; `refused`: the device has
 * tried it and gone back to what it had; `working`: it is there; `behind`: it is there, but something
 * has been changed on the site since.
 */
export type LoadState =
  'empty' | 'preparing' | 'failed' | 'waiting' | 'refused' | 'working' | 'behind';

export interface LoadedDevice {
  device: Device;
  state: LoadState;
  /** The configuration loaded last; `null` when nothing was or before there were configurations. */
  configuration: string | null;
}

/** What the devices service knows about the person. */
export interface DevicesKnowledge {
  devices: readonly Device[];
  packages: readonly DevicePackage[];
  /** What the devices have told, the newest first. */
  deliveries: readonly Delivery[];
  configurations: readonly Configuration[];
  /** Version of the voice and controls. */
  configVersion: number;
  /** Own things with enough photos. */
  ready: readonly PersonalItem[];
}

/** The state of every device that is connected now. */
export function loadedDevices(known: DevicesKnowledge): LoadedDevice[] {
  const newest = newestOf(known.packages);
  const now = known.configurations.find((c) => c.id === newest?.configurationId);
  return known.devices
    .filter((d) => !d.revoked)
    .map((device) => ({
      device,
      state: stateOf(device, newest, now, known),
      configuration: now?.name ?? newest?.configurationName ?? null,
    }));
}

export function newestOf(packages: readonly DevicePackage[]): DevicePackage | null {
  const [newest] = [...packages].sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  return newest ?? null;
}

function stateOf(
  device: Device,
  newest: DevicePackage | null,
  configuration: Configuration | undefined,
  { deliveries, configVersion, ready }: DevicesKnowledge,
): LoadState {
  if (!newest) {
    return 'empty';
  }
  if (newest.status === 'Removed') {
    return device.installedPackageId ? 'behind' : 'empty';
  }
  if (newest.status !== 'Ready') {
    return newest.status === 'Requested' ? 'preparing' : 'failed';
  }
  if (device.installedPackageId !== newest.id) {
    const last = deliveries.find((l) => l.deviceId === device.id && l.packageId === newest.id);
    return last?.kind === 'Failed' ? 'refused' : 'waiting';
  }
  const isOld =
    configVersion > newest.configVersion ||
    (configuration !== undefined &&
      (configuration.revision > (newest.configurationRevision ?? 0) ||
        hasNewPhotos(configuration, newest, ready)));
  return isOld ? 'behind' : 'working';
}

/** An own thing of the configuration has got its photos, or other ones, after it was loaded. */
function hasNewPhotos(
  { items }: Configuration,
  { personalItems }: DevicePackage,
  ready: readonly PersonalItem[],
): boolean {
  return ready.some(
    (thing) =>
      items.some((i) => i.itemId === thing.id) &&
      !personalItems.some((p) => p.id === thing.id && p.readyAt === thing.readyAt),
  );
}

@Injectable({ providedIn: 'root' })
export class MyDevices {
  private readonly api = inject(DevicesApi);

  async load(): Promise<DevicesKnowledge> {
    const [devices, packages, configurations, config, deliveries, ready] = await Promise.all([
      this.api.devices(),
      this.api.packages(),
      this.api.configurations(),
      this.api.config(),
      // Without these two the page only says less.
      this.api.deliveries().catch(() => []),
      this.api.personalItems().catch(() => []),
    ]);
    return { devices, packages, configurations, configVersion: config.version, deliveries, ready };
  }
}
