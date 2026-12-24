/** Mirrors the catalog service API (`service/catalog/src/SensePath.Catalog.Api/Endpoints`). */

export type DatasetStatus = 'Draft' | 'Labeling' | 'InReview' | 'Ready';

export const DATASET_STATUSES: readonly DatasetStatus[] = [
  'Draft',
  'Labeling',
  'InReview',
  'Ready',
];

/** A training dataset (labeled, trains a model) or a personal item (photos of one own thing). */
export type DatasetKind = 'training' | 'personal';

/** A personal item needs at least this many photos (the catalog checks it too). */
export const MIN_PERSONAL_PHOTOS = 3;

/** With fewer different photos another side still helps to recognise the item; the device advises the same. */
export const ENOUGH_PERSONAL_PHOTOS = 6;

/** `-` in front means descending. */
export type DatasetSort =
  'name' | '-name' | 'updatedAt' | '-updatedAt' | 'createdAt' | '-createdAt';

export interface DatasetQuery {
  kind?: DatasetKind;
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
  kind?: DatasetKind;
  /** An admin sent it back to labeling with a note. */
  returned?: boolean;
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
  /** Missing means training (older responses). */
  kind?: DatasetKind;
}

export interface SaveDataset {
  name: string;
  description: string | null;
  classIds: string[];
  /** Only when creating; the kind cannot change later. */
  kind?: DatasetKind;
}

export interface ObjectClass {
  id: string;
  key: string;
  name: string;
  /** Shared library (the classes of the ready-made dataset) rather than the person's own class. */
  library: boolean;
}

export interface CreateClass {
  key: string;
  name: string;
}

export interface StarterClass extends DatasetClass {
  /** Photos that show it. */
  photos: number;
  previewUrl: string | null;
}

/** The ready-made dataset that comes with the service. */
export interface Starter {
  datasetId: string;
  name: string;
  description: string | null;
  /** False while its photos are still being cleaned after an installation or an update. */
  ready: boolean;
  photos: number;
  classes: StarterClass[];
}

/** A photo of the ready-made dataset with whom to credit for it. */
export interface StarterPhoto extends PhotoCredit {
  id: string;
  thumbnailUrl: string | null;
  classIds: string[];
}

export interface CopyStarter {
  name: string;
  classIds: string[];
}

export interface PhotoConsent {
  givenAt: string | null;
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

export type PhotoRejection = 'Unreadable' | 'TooSmall' | 'TooLarge' | 'NotProcessed';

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

/** A dataset of somebody else that waits for boxes; `note` says why an admin sent it back. */
export interface LabelingTask {
  id: string;
  name: string;
  updatedAt: string;
  note: string | null;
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
  /** For photos of the ready-made dataset and those that came with an archive. */
  credit?: PhotoCredit | null;
}

/** Whom the licence of a photo tells to name. */
export interface PhotoCredit {
  source: string;
  author: string | null;
  page: string;
  license: string;
  licenseUrl: string;
}

/** Same limits as the catalog domain (`DatasetImage`), checked early to spare a round trip. */
export const IMAGE_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

export const CATALOG_API = '/api/catalog';
