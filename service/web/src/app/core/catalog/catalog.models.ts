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
  /** Why an admin sent the dataset back to labeling. */
  reviewNote?: string | null;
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

/**
 * `Uploaded`: the file is in storage and waits for the media service to clean it.
 * `Processed`: metadata stripped, faces blurred, preview made. `Rejected`: media could not use it.
 */
export type ImageStatus = 'AwaitingUpload' | 'Uploaded' | 'Processed' | 'Rejected';

export type PhotoRejection = 'Unreadable' | 'TooSmall' | 'TooLarge';

export interface ImageItem {
  id: string;
  fileName: string | null;
  contentType: string;
  sizeBytes: number | null;
  status: ImageStatus;
  /** Signed link to the cleaned copy once processed; null when rejected. */
  downloadUrl: string | null;
  /** Signed link to the 256 px preview; only once processed. */
  thumbnailUrl: string | null;
  width: number | null;
  height: number | null;
  facesBlurred: number | null;
  /** An earlier photo of the same dataset that looks almost the same. */
  duplicateOf: string | null;
  rejection: PhotoRejection | null;
  createdAt: string;
}

/** Where to label (Label Studio project) and how many photos are done. */
export interface LabelingState {
  url: string;
  done: number;
  total: number;
}

/** A box in fractions of the photo (0..1 from the top-left corner). */
export interface Box {
  classId: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AnnotatedImage {
  id: string;
  fileName: string | null;
  downloadUrl: string | null;
  width: number | null;
  height: number | null;
  boxes: Box[];
}

/** Same limits as the catalog domain (`DatasetImage`), checked early to spare a round trip. */
export const IMAGE_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

export const CATALOG_API = '/api/catalog';
