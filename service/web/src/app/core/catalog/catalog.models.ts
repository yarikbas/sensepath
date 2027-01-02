/** Mirrors the catalog service API (`service/catalog/src/SensePath.Catalog.Api/Endpoints`). */

/** `Labeling`: an annotator checks the owner's photos. `Ready`: a model can be trained. */
export type DatasetStatus = 'Draft' | 'Labeling' | 'Ready';

export const DATASET_STATUSES: readonly DatasetStatus[] = ['Draft', 'Labeling', 'Ready'];

/**
 * A training dataset (labeled, trains a model), a personal item (photos of one own thing) or a wanted
 * one: any thing of a kind the catalogue does not have. Photos of such things are collected for the person.
 */
export type DatasetKind = 'training' | 'personal' | 'wanted';

/** A personal item needs at least this many photos (the catalog checks it too). */
export const MIN_PERSONAL_PHOTOS = 3;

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
  classIds?: string[];
  updatedAt: string;
  kind?: DatasetKind;
  /** An annotator gave it back with a note. */
  returned?: boolean;
  /** Names of its classes. */
  classes?: string[];
  /** The owner's cleaned photos, and about how many of them an annotator has decided. */
  photos?: number;
  checked?: number;
  /** A link to its oldest photo, for a short time. */
  cover?: string | null;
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
  /** From the catalogue: its photos are there already. */
  library?: boolean;
}

export interface Dataset {
  id: string;
  name: string;
  description: string | null;
  status: DatasetStatus;
  classes: DatasetClass[];
  createdAt: string;
  updatedAt: string;
  /** It came back from the check: names of the things left without a good photo, comma-separated. */
  reviewNote?: string | null;
  /** Accepted photos go into the common catalogue. */
  publishesPhotos?: boolean;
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

/** A page of them: the catalogue has thousands. */
export interface StarterPhotos {
  items: StarterPhoto[];
  total: number;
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

/** What an annotator decided about a photo. */
export type PhotoCheck = 'Waiting' | 'Accepted' | 'Refused';

/** Why an annotator refused it; `Unsuitable` must not be shown to anybody, `Other` comes with a note. */
export const PHOTO_REFUSALS = ['NotThere', 'Unclear', 'TooSmall', 'Unsuitable', 'Other'] as const;

export type PhotoRefusal = (typeof PHOTO_REFUSALS)[number];

/** The note of `Other` (the catalog checks it too). */
export const MAX_REFUSAL_NOTE = 300;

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
  /** What the owner says is on the photo; missing in older datasets. */
  classId?: string | null;
  check?: PhotoCheck;
  refusal?: PhotoRefusal | null;
  refusalNote?: string | null;
  /** Joined the dataset with a thing of the catalogue. */
  fromCatalogue?: boolean;
}

/** Photos of others that this annotator could check now, and what they have decided already. */
export interface CheckSummary {
  waiting: number;
  /** Own photos wait too, but somebody else has to check them. */
  ownWaiting: number;
  accepted: number;
  refused: number;
}

/** One photo on the desk of an annotator. Nobody tells whose it is. */
export interface CheckPhoto {
  id: string;
  downloadUrl: string;
  width: number;
  height: number;
  /** What the owner says is on it. */
  classId: string | null;
  /** Everything the model will look for: all of it has to be outlined. */
  classes: DatasetClass[];
  /** Things of the catalogue that have a box here besides them. */
  others: DatasetClass[];
  boxes: Box[];
  check: PhotoCheck;
  refusal: PhotoRefusal | null;
  refusalNote: string | null;
}

export type CheckDecision = { boxes: Box[] } | { refusal: PhotoRefusal; note: string | null };

export interface CheckedPhoto {
  id: string;
  /** Null for an unsuitable photo: nobody has to see it again. */
  thumbnailUrl: string | null;
  classes: string[];
  check: PhotoCheck;
  refusal: PhotoRefusal | null;
  refusalNote: string | null;
  checkedAt: string;
  canChange: boolean;
}

export interface CheckHistory {
  items: CheckedPhoto[];
  total: number;
  page: number;
  pageSize: number;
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
