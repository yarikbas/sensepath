import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { DevicesApi } from '../../core/devices/devices-api';
import { devicesErrorKey } from '../../core/devices/devices-errors';
import { Delivery, Device, PairingCode } from '../../core/devices/devices.models';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';

/** The user's wearables: pair a new one with a 6-digit code, disconnect, see what they installed (`/devices`). */
@Component({
  selector: 'app-devices-page',
  imports: [MatButtonModule, TranslocoPipe, LocalDatePipe],
  templateUrl: './devices.page.html',
  styleUrl: './devices.page.scss',
})
export class DevicesPage implements OnInit {
  private readonly api = inject(DevicesApi);

  protected readonly devices = signal<Device[] | null>(null);
  protected readonly deliveries = signal<Delivery[]>([]);
  protected readonly code = signal<PairingCode | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  /** Device names by id, for the delivery log. */
  protected readonly names = computed(
    () => new Map((this.devices() ?? []).map((d) => [d.id, d.name] as const)),
  );

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  /** "482913" → "4 8 2 9 1 3", so a screen reader reads digits, not "four hundred eighty-two thousand". */
  protected spelled(code: string): string {
    return code.split('').join(' ');
  }

  protected async pair(): Promise<void> {
    await this.run(async () => this.code.set(await this.api.pairingCode()));
  }

  protected async revoke(device: Device): Promise<void> {
    await this.run(async () => {
      await this.api.revoke(device.id);
      this.devices.set(await this.api.devices());
    });
  }

  private async load(): Promise<void> {
    try {
      const [devices, deliveries] = await Promise.all([this.api.devices(), this.api.deliveries()]);
      this.devices.set(devices);
      this.deliveries.set(deliveries);
    } catch (e) {
      this.error.set(devicesErrorKey(e));
    }
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
    } catch (e) {
      this.error.set(devicesErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }
}
