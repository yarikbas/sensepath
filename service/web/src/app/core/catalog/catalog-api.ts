import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  AnnotatedImage,
  Box,
  CATALOG_API,
  CheckDecision,
  CheckHistory,
  CheckPhoto,
  CheckSummary,
  CreateClass,
  Dataset,
  DatasetPage,
  DatasetQuery,
  ImageItem,
  ObjectClass,
  PhotoConsent,
  PhotoCredit,
  SaveDataset,
  Starter,
  StarterPhotos,
  UploadTicket,
} from './catalog.models';

const CHECKING = `${CATALOG_API}/labeling`;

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

  async deleteClass(id: string): Promise<void> {
    await firstValueFrom(this.http.delete(`${CATALOG_API}/classes/${id}`));
  }

  starter(): Promise<Starter> {
    return firstValueFrom(this.http.get<Starter>(`${CATALOG_API}/starter`));
  }

  /** Every photo of the ready-made dataset with its author and licence. */
  starterPhotos(page: number): Promise<StarterPhotos> {
    return firstValueFrom(
      this.http.get<StarterPhotos>(`${CATALOG_API}/starter/photos`, { params: { page } }),
    );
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
  async uploadImage(datasetId: string, file: File, classId?: string): Promise<ImageItem> {
    const images = `${CATALOG_API}/datasets/${datasetId}/images`;
    const ticket = await firstValueFrom(
      this.http.post<UploadTicket>(images, {
        contentType: file.type,
        fileName: file.name,
        ...(classId ? { classId } : {}),
      }),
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

  /**
   * The owner has finished: to an annotator, or `Ready` at once when every photo is from the catalogue.
   * `publish`: accepted photos may go into the common catalogue, where everybody sees them.
   */
  send(datasetId: string, publish: boolean): Promise<Dataset> {
    return firstValueFrom(
      this.http.post<Dataset>(`${CATALOG_API}/datasets/${datasetId}/send`, { publish }),
    );
  }

  /** Back to a draft, to change it. Accepted photos stay accepted. */
  reopen(datasetId: string): Promise<Dataset> {
    return firstValueFrom(
      this.http.post<Dataset>(`${CATALOG_API}/datasets/${datasetId}/reopen`, null),
    );
  }

  checkSummary(): Promise<CheckSummary> {
    return firstValueFrom(this.http.get<CheckSummary>(CHECKING));
  }

  /**
   * Annotators: a photo picked at random, or null when none waits. It stays theirs for a quarter of an hour, so a
   * reload shows it again; `insteadOf` gives it back for another one.
   */
  nextPhoto(insteadOf?: string): Promise<CheckPhoto | null> {
    return firstValueFrom(
      this.http.post<CheckPhoto | null>(`${CHECKING}/next`, null, {
        params: insteadOf ? { insteadOf } : {},
      }),
    );
  }

  /** What else can be marked on a photo: everything the catalogue has. */
  checkCatalogue(): Promise<ObjectClass[]> {
    return firstValueFrom(this.http.get<ObjectClass[]>(`${CHECKING}/classes`));
  }

  checkHistory(page: number): Promise<CheckHistory> {
    return firstValueFrom(this.http.get<CheckHistory>(`${CHECKING}/history`, { params: { page } }));
  }

  /** An own decision, to correct it while the rest of the dataset is still being checked. */
  checkedPhoto(photoId: string): Promise<CheckPhoto> {
    return firstValueFrom(this.http.get<CheckPhoto>(`${CHECKING}/photos/${photoId}`));
  }

  async decide(photoId: string, decision: CheckDecision): Promise<void> {
    await firstValueFrom(this.http.put(`${CHECKING}/photos/${photoId}`, decision));
  }

  /** Gives a thing its proper name in the whole dataset; the answer is the class that is used now. */
  correctClass(photoId: string, classId: string, body: CreateClass): Promise<ObjectClass> {
    return firstValueFrom(
      this.http.put<ObjectClass>(`${CHECKING}/photos/${photoId}/classes/${classId}`, body),
    );
  }

  annotations(datasetId: string): Promise<AnnotatedImage[]> {
    return firstValueFrom(
      this.http.get<AnnotatedImage[]>(`${CATALOG_API}/datasets/${datasetId}/annotations`),
    );
  }
}
