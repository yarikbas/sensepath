import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  DEVICES_API,
  Delivery,
  Device,
  DeviceConfig,
  DevicePackage,
  DeviceSettings,
  PairingCode,
  PersonalItem,
  PublishedModel,
} from './devices.models';

/** Typed client of the devices service (through the gateway). */
@Injectable({ providedIn: 'root' })
export class DevicesApi {
  private readonly http = inject(HttpClient);

  config(): Promise<DeviceConfig> {
    return firstValueFrom(this.http.get<DeviceConfig>(`${DEVICES_API}/config`));
  }

  saveConfig(settings: DeviceSettings): Promise<DeviceConfig> {
    return firstValueFrom(this.http.put<DeviceConfig>(`${DEVICES_API}/config`, settings));
  }

  pairingCode(): Promise<PairingCode> {
    return firstValueFrom(this.http.post<PairingCode>(`${DEVICES_API}/pairing-codes`, {}));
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

  requestPackage(modelId: string): Promise<DevicePackage> {
    return firstValueFrom(this.http.post<DevicePackage>(`${DEVICES_API}/packages`, { modelId }));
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
