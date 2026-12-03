import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  CATALOG_API,
  CreateClass,
  Dataset,
  DatasetPage,
  DatasetQuery,
  ImageItem,
  ObjectClass,
  SaveDataset,
  UploadTicket,
} from './catalog.models';

/** Typed client of the catalog service (through the gateway). */
@Injectable({ providedIn: 'root' })
export class CatalogApi {
  private readonly http = inject(HttpClient);

  listDatasets(query: DatasetQuery): Promise<DatasetPage> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        params = params.set(key, String(value));
      }
    }
    return firstValueFrom(this.http.get<DatasetPage>(`${CATALOG_API}/datasets`, { params }));
  }

  getDataset(id: string): Promise<Dataset> {
    return firstValueFrom(this.http.get<Dataset>(`${CATALOG_API}/datasets/${id}`));
  }

  createDataset(body: SaveDataset): Promise<Dataset> {
    return firstValueFrom(this.http.post<Dataset>(`${CATALOG_API}/datasets`, body));
  }

  updateDataset(id: string, body: SaveDataset): Promise<Dataset> {
    return firstValueFrom(this.http.put<Dataset>(`${CATALOG_API}/datasets/${id}`, body));
  }

  async deleteDataset(id: string): Promise<void> {
    await firstValueFrom(this.http.delete(`${CATALOG_API}/datasets/${id}`));
  }

  listClasses(): Promise<ObjectClass[]> {
    return firstValueFrom(this.http.get<ObjectClass[]>(`${CATALOG_API}/classes`));
  }

  createClass(body: CreateClass): Promise<ObjectClass> {
    return firstValueFrom(this.http.post<ObjectClass>(`${CATALOG_API}/classes`, body));
  }

  listImages(datasetId: string): Promise<ImageItem[]> {
    return firstValueFrom(
      this.http.get<ImageItem[]>(`${CATALOG_API}/datasets/${datasetId}/images`),
    );
  }

  /**
   * Three steps: catalog gives a short-lived signed link, the browser puts the file straight into
   * storage (the file never passes through our services), then catalog checks it and records it.
   * The link is absolute, so the auth interceptor does not attach our token to it.
   */
  async uploadImage(datasetId: string, file: File): Promise<ImageItem> {
    const images = `${CATALOG_API}/datasets/${datasetId}/images`;
    const ticket = await firstValueFrom(
      this.http.post<UploadTicket>(images, { contentType: file.type, fileName: file.name }),
    );
    await firstValueFrom(
      this.http.put(ticket.uploadUrl, file, { headers: { 'Content-Type': ticket.contentType } }),
    );
    return firstValueFrom(this.http.post<ImageItem>(`${images}/${ticket.id}/complete`, {}));
  }

  async deleteImage(datasetId: string, imageId: string): Promise<void> {
    await firstValueFrom(
      this.http.delete(`${CATALOG_API}/datasets/${datasetId}/images/${imageId}`),
    );
  }
}
