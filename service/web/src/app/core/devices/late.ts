import { Delivery, Device, DevicePackage } from './devices.models';

/** A device that works without the newest package, so the last changes do not count on it. */
export interface LateDevice {
  device: Device;
  /** It has tried and gone back to what it had. */
  refused: boolean;
}

/** `deliveries`: what the devices have told, the newest first. */
export function lateDevices(
  newest: DevicePackage | null,
  devices: readonly Device[],
  deliveries: readonly Delivery[],
): LateDevice[] {
  if (!newest) {
    return [];
  }
  return devices
    .filter((d) => !d.revoked && d.installedPackageId !== newest.id)
    .map((device) => {
      const last = deliveries.find((l) => l.deviceId === device.id && l.packageId === newest.id);
      return { device, refused: last?.kind === 'Failed' };
    })
    .filter(({ device, refused }) => refused || device.installedPackageId !== null);
}
