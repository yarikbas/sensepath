import { DEVICE, PACKAGE } from '../../../testing/devices';
import { Delivery, DeliveryKind } from './devices.models';
import { lateDevices } from './late';

describe('devices without the newest package', () => {
  const newest = { ...PACKAGE, id: 'p2', requestedAt: '2026-12-11T10:00:00Z' };
  const has = (installedPackageId: string | null) => ({ ...DEVICE, installedPackageId });
  const told = (kind: DeliveryKind, packageId = 'p2'): Delivery => ({
    deviceId: DEVICE.id,
    packageId,
    kind,
    detail: null,
    at: '',
  });

  it('are none when the device has it, is disconnected or there is no package', () => {
    expect(lateDevices(newest, [has('p2')], [])).toEqual([]);
    expect(lateDevices(newest, [{ ...has('p1'), revoked: true }], [])).toEqual([]);
    expect(lateDevices(null, [has('p1')], [])).toEqual([]);
  });

  it('are those that work with the one before', () => {
    const device = has('p1');
    expect(lateDevices(newest, [device], [told('Downloaded')])).toEqual([
      { device, refused: false },
    ]);
  });

  it('are not those that have never had a package: the pages say that in another way', () => {
    expect(lateDevices(newest, [has(null)], [])).toEqual([]);
  });

  it('are those that could not start it, by the last thing they said', () => {
    const device = has('p1');
    // The newest delivery comes first.
    const back = [told('Installed', 'p1'), told('Failed'), told('Installed')];
    expect(lateDevices(newest, [device], back)).toEqual([{ device, refused: true }]);
    const again = [told('Downloaded'), told('Failed')];
    expect(lateDevices(newest, [device], again)).toEqual([{ device, refused: false }]);
    expect(lateDevices(newest, [has(null)], [told('Failed')])).toEqual([
      { device: has(null), refused: true },
    ]);
  });
});
