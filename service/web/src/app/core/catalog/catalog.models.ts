/** Mirrors the catalog service API (`service/catalog/src/SensePath.Catalog.Api/Endpoints`). */

export type DatasetStatus = 'Draft' | 'Labeling' | 'InReview' | 'Ready';

export const DATASET_STATUSES: readonly DatasetStatus[] = [
  'Draft',
  'Labeling',
  'InReview',
  'Ready',
];

/** `-` in front means descending. */
export type DatasetSort =
  'name' | '-name' | 'updatedAt' | '-updatedAt' | 'createdAt' | '-createdAt';

export interface DatasetQuery {
  search?: string;
  status?: DatasetStatus;
  sort?: DatasetSort;
  page?: number;
  pageSize?: number;
}

export interface DatasetSummary {
  id: string;
  name: string;
  status: DatasetStatus;
  classCount: number;
  updatedAt: string;
}

export interface DatasetPage {
  items: DatasetSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface DatasetClass {
  id: string;
  key: string;
  name: string;
}

export interface Dataset {
  id: string;
  name: string;
  description: string | null;
  status: DatasetStatus;
  classes: DatasetClass[];
  createdAt: string;
  updatedAt: string;
}

export interface SaveDataset {
  name: string;
  description: string | null;
  classIds: string[];
}

export interface ObjectClass {
  id: string;
  key: string;
  name: string;
  /** Shared starter library (managed by admins) rather than the person's own class. */
  library: boolean;
}

export interface CreateClass {
  key: string;
  name: string;
}

export interface UploadTicket {
  id: string;
  uploadUrl: string;
  contentType: string;
  expiresAt: string;
  maxSizeBytes: number;
}

export interface ImageItem {
  id: string;
  fileName: string | null;
  contentType: string;
  sizeBytes: number | null;
  status: 'AwaitingUpload' | 'Uploaded';
  downloadUrl: string | null;
  createdAt: string;
}

/** Same limits as the catalog domain (`DatasetImage`), checked early to spare a round trip. */
export const IMAGE_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

export const CATALOG_API = '/api/catalog';
