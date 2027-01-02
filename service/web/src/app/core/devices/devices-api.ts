import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  Configuration,
  DEVICES_API,
  Delivery,
  Device,
  DeviceConfig,
  DevicePackage,
  DeviceSettings,
  PersonalItem,
  PublishedModel,
  SaveConfiguration,
  VisibleDevice,
} from './devices.models';

/** Typed client of the devices service (through the gateway). */
@Injectable({ providedIn: 'root' })
export class DevicesApi {
  private readonly http = inject(HttpClient);

  config(): Promise<DeviceConfig> {
    return firstValueFrom(this.http.get<DeviceConfig>(`${DEVICES_API}/config`));
  }

  /** `replaces` is the version that was changed: a newer one is not overwritten, the answer is a conflict. */
  saveConfig(settings: DeviceSettings, replaces: number): Promise<DeviceConfig> {
    return firstValueFrom(
      this.http.put<DeviceConfig>(`${DEVICES_API}/config`, settings, { params: { replaces } }),
    );
  }

  /** Devices in the same network that wait for a person to take them. */
  visibleDevices(): Promise<VisibleDevice[]> {
    return firstValueFrom(this.http.get<VisibleDevice[]>(`${DEVICES_API}/visible-devices`));
  }

  /** 404: the device waits no longer, its button has to be pressed again. */
  pair(id: string): Promise<Device> {
    return firstValueFrom(
      this.http.post<Device>(`${DEVICES_API}/visible-devices/${id}/pair`, null),
    );
  }

  devices(): Promise<Device[]> {
    return firstValueFrom(this.http.get<Device[]>(`${DEVICES_API}/devices`));
  }

  revoke(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${DEVICES_API}/devices/${id}`));
  }

  deliveries(): Promise<Delivery[]> {
    return firstValueFrom(this.http.get<Delivery[]>(`${DEVICES_API}/deliveries`));
  }

  models(): Promise<PublishedModel[]> {
    return firstValueFrom(this.http.get<PublishedModel[]>(`${DEVICES_API}/models`));
  }

  /** Only the ready ones. */
  personalItems(): Promise<PersonalItem[]> {
    return firstValueFrom(this.http.get<PersonalItem[]>(`${DEVICES_API}/personal-items`));
  }

  configurations(): Promise<Configuration[]> {
    return firstValueFrom(this.http.get<Configuration[]>(`${DEVICES_API}/configurations`));
  }

  /** What the model does not know, it starts to learn at once. */
  createConfiguration(body: SaveConfiguration): Promise<Configuration> {
    return firstValueFrom(this.http.post<Configuration>(`${DEVICES_API}/configurations`, body));
  }

  changeConfiguration(id: string, body: SaveConfiguration): Promise<Configuration> {
    return firstValueFrom(
      this.http.put<Configuration>(`${DEVICES_API}/configurations/${id}`, body),
    );
  }

  /** A device keeps what it has. */
  async deleteConfiguration(id: string): Promise<void> {
    await firstValueFrom(this.http.delete(`${DEVICES_API}/configurations/${id}`));
  }

  /** The package goes to the devices of the person by itself. */
  loadConfiguration(configurationId: string): Promise<DevicePackage> {
    return firstValueFrom(
      this.http.post<DevicePackage>(`${DEVICES_API}/packages`, { configurationId }),
    );
  }

  packages(): Promise<DevicePackage[]> {
    return firstValueFrom(this.http.get<DevicePackage[]>(`${DEVICES_API}/packages`));
  }

  /** The zip itself; fetched with the user's token, so a plain link would not work. */
  packageFile(id: string): Promise<Blob> {
    return firstValueFrom(
      this.http.get(`${DEVICES_API}/packages/${id}/file`, { responseType: 'blob' }),
    );
  }
}
