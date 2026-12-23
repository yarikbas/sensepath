import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  AnnotatedImage,
  Box,
  CATALOG_API,
  CopyStarter,
  CreateClass,
  Dataset,
  DatasetPage,
  DatasetQuery,
  DatasetSummary,
  ImageItem,
  LabelingState,
  LabelingTask,
  ObjectClass,
  PhotoConsent,
  PhotoCredit,
  SaveDataset,
  Starter,
  StarterPhoto,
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

  starter(): Promise<Starter> {
    return firstValueFrom(this.http.get<Starter>(`${CATALOG_API}/starter`));
  }

  /** Every photo of the ready-made dataset with its author and licence. */
  starterPhotos(): Promise<StarterPhoto[]> {
    return firstValueFrom(this.http.get<StarterPhoto[]>(`${CATALOG_API}/starter/photos`));
  }

  /** The person's own dataset with the ready-made photos of these classes; it can be trained at once. */
  copyStarter(body: CopyStarter): Promise<Dataset> {
    return firstValueFrom(this.http.post<Dataset>(`${CATALOG_API}/starter/copy`, body));
  }

  listImages(datasetId: string): Promise<ImageItem[]> {
    return firstValueFrom(
      this.http.get<ImageItem[]>(`${CATALOG_API}/datasets/${datasetId}/images`),
    );
  }

  /** When the person agreed to the processing of their photos; `null` until they do. */
  async photoConsent(): Promise<string | null> {
    const consent = await firstValueFrom(
      this.http.get<PhotoConsent>(`${CATALOG_API}/photo-consent`),
    );
    return consent.givenAt;
  }

  async givePhotoConsent(): Promise<string | null> {
    const consent = await firstValueFrom(
      this.http.post<PhotoConsent>(`${CATALOG_API}/photo-consent`, null),
    );
    return consent.givenAt;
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

  /** The cleaned photo itself, by the signed link from `listImages` or `annotations`. */
  downloadPhoto(url: string): Promise<Blob> {
    return firstValueFrom(this.http.get(url, { responseType: 'blob' }));
  }

  /** The boxes and the credit of a photo that was labelled elsewhere; only in a draft. */
  async saveLabels(
    datasetId: string,
    imageId: string,
    boxes: Box[],
    credit: PhotoCredit | null,
  ): Promise<void> {
    await firstValueFrom(
      this.http.put(`${CATALOG_API}/datasets/${datasetId}/images/${imageId}/labels`, {
        boxes,
        credit,
      }),
    );
  }

  async deleteImage(datasetId: string, imageId: string): Promise<void> {
    await firstValueFrom(
      this.http.delete(`${CATALOG_API}/datasets/${datasetId}/images/${imageId}`),
    );
  }

  /** A personal item with enough cleaned photos becomes Ready and goes into the next device package. */
  markPersonalReady(datasetId: string): Promise<Dataset> {
    return firstValueFrom(
      this.http.post<Dataset>(`${CATALOG_API}/datasets/${datasetId}/personal/ready`, null),
    );
  }

  /** Back to Draft to change the photos; devices forget the item until it is ready again. */
  reopenPersonal(datasetId: string): Promise<Dataset> {
    return firstValueFrom(
      this.http.post<Dataset>(`${CATALOG_API}/datasets/${datasetId}/personal/reopen`, null),
    );
  }

  /** Creates the labeling project; the dataset moves from Draft to Labeling. */
  startLabeling(datasetId: string): Promise<LabelingState> {
    return firstValueFrom(
      this.http.post<LabelingState>(`${CATALOG_API}/datasets/${datasetId}/labeling`, null),
    );
  }

  getLabeling(datasetId: string): Promise<LabelingState> {
    return firstValueFrom(
      this.http.get<LabelingState>(`${CATALOG_API}/datasets/${datasetId}/labeling`),
    );
  }

  /** Copies the labels and hands the dataset to an admin (409 LabelingIncomplete while photos are left). */
  async submitLabeling(datasetId: string): Promise<void> {
    await firstValueFrom(
      this.http.post(`${CATALOG_API}/datasets/${datasetId}/labeling/submit`, null),
    );
  }

  /** Annotators and admins: everybody's datasets that wait for boxes. */
  labelingTasks(): Promise<LabelingTask[]> {
    return firstValueFrom(this.http.get<LabelingTask[]>(`${CATALOG_API}/labeling`));
  }

  /** Admin: datasets waiting for review. */
  reviewQueue(): Promise<DatasetSummary[]> {
    return firstValueFrom(this.http.get<DatasetSummary[]>(`${CATALOG_API}/review`));
  }

  annotations(datasetId: string): Promise<AnnotatedImage[]> {
    return firstValueFrom(
      this.http.get<AnnotatedImage[]>(`${CATALOG_API}/datasets/${datasetId}/annotations`),
    );
  }

  approve(datasetId: string): Promise<Dataset> {
    return firstValueFrom(
      this.http.post<Dataset>(`${CATALOG_API}/datasets/${datasetId}/review/approve`, null),
    );
  }

  reject(datasetId: string, note: string): Promise<Dataset> {
    return firstValueFrom(
      this.http.post<Dataset>(`${CATALOG_API}/datasets/${datasetId}/review/reject`, { note }),
    );
  }
}
