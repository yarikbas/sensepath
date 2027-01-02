import { ItemCounts } from '../training/model-quality';
import { ModelPurpose } from '../training/training.models';

/** Shapes of the devices service API (through the gateway at /api/devices). */

export const DEVICES_API = '/api/devices';

export type Language = 'uk' | 'en';
export type UncertaintyFormat = 'words' | 'percent';
export type DirectionFormat = 'sides' | 'clock';
export type PackageStatus = 'Requested' | 'Ready' | 'Failed' | 'Removed';
export type DeliveryKind = 'Downloaded' | 'Installed' | 'Failed';

/** What the wearable does and says (DeviceSettings in the devices service). */
export interface DeviceSettings {
  language: Language;
  voice: string;
  /** 0.5..2 */
  speechRate: number;
  /** 0..100 */
  volume: number;
  uncertainty: UncertaintyFormat;
  /** 0.2..0.95: the device stays silent about less certain detections. */
  confidenceThreshold: number;
  direction: DirectionFormat;
  /** Class keys the device announces; empty means every class of the model. */
  activeClasses: string[];
  /** Joystick action → gesture. */
  joystick: Record<string, string>;
}

export interface DeviceConfig {
  version: number;
  settings: DeviceSettings;
  createdAt: string;
}

export interface Device {
  id: string;
  name: string;
  pairedAt: string;
  lastSeenAt: string | null;
  revoked: boolean;
  installedPackageId: string | null;
}

/** How a model did on photos it did not learn from. */
export interface ModelQuality {
  photos: number;
  items: ItemCounts[];
}

/** A model an admin published for devices. */
export interface PublishedModel {
  id: string;
  /** With the version, as packages call the model; without a title it is made of class keys. */
  name: string;
  /** What the owner calls the model; empty for models published before models had names. */
  title: string;
  purpose: ModelPurpose;
  /** Who made it; `null` when nobody signed it. */
  author: string | null;
  mine: boolean;
  /** `null`: nobody counted. */
  quality: ModelQuality | null;
  version: number;
  labels: string[];
  /** Class key → how the owner of the model calls it. */
  classNames?: Record<string, string>;
  hasBlob: boolean;
  publishedAt: string;
  /** Trained on the ready-made dataset: the model everyone can start with. */
  starter?: boolean;
}

/** An own thing of the person in a configuration and the class it belongs to. */
export interface ConfigurationItem {
  itemId: string;
  classKey: string;
}

/** What the cloud teaches the model of a configuration. */
export interface ConfigurationTraining {
  /** Class keys that the ready model does not know. */
  things: string[];
  expectedAt: string;
  /** `null`: the model is still learning. */
  finishedAt: string | null;
  /** Nothing is really learned: the training is only shown. */
  demo: boolean;
}

/** What to save as a configuration. */
export interface SaveConfiguration {
  name: string;
  /** The ready model it is made of. */
  modelId: string;
  /** Class keys of the catalogue. */
  things: string[];
  items: ConfigurationItem[];
  /** `updatedAt` of the version that was changed: the service refuses when there is a newer one. */
  changedFrom?: string;
}

/** What a device of the person recognises, under a name they gave. */
export interface Configuration extends SaveConfiguration {
  id: string;
  /** `null`: the model is no longer there. */
  modelName: string | null;
  /** Grows with every change. */
  revision: number;
  updatedAt: string;
  training: ConfigurationTraining | null;
  /** Class keys of the things that the ready model does not know: a device cannot look for them yet. */
  unknown: string[];
}

/** A device in the same network whose button was pressed a moment ago. */
export interface VisibleDevice {
  id: string;
  /** The device says this name aloud. */
  name: string;
  visibleUntil: string;
}

export interface DevicePackage {
  id: string;
  /** Missing in packages made before there were configurations. */
  configurationId?: string | null;
  configurationName?: string | null;
  configurationRevision?: number | null;
  modelId: string;
  modelName: string;
  modelVersion: number;
  configVersion: number;
  /** Own items whose photos are inside, each with the `readyAt` it had then. */
  personalItems: { id: string; readyAt: string }[];
  status: PackageStatus;
  sizeBytes: number | null;
  sha256: string | null;
  /** The packager's own error text; only for admins. */
  error: string | null;
  requestedAt: string;
  readyAt: string | null;
}

/** A ready personal item, as the devices service knows it. */
export interface PersonalItem {
  id: string;
  name: string;
  classKey: string;
  photos: number;
  /** The last time it was marked ready. */
  readyAt: string;
}

export interface Delivery {
  deviceId: string;
  packageId: string;
  kind: DeliveryKind;
  detail: string | null;
  at: string;
}

/** Limits of DeviceSettings.Validate in the devices service. */
export const LIMITS = {
  speechRate: { min: 0.5, max: 2, step: 0.25 },
  /** The device never speaks more quietly (MIN_VOLUME in its runtime): speech is the only way out of silence. */
  volume: { min: 20, max: 100, step: 10 },
  confidenceThreshold: { min: 0.2, max: 0.95, step: 0.05 },
} as const;

/** Every joystick action and the gestures it may use (DeviceSettings.DefaultJoystick / Gestures). */
export const JOYSTICK_ACTIONS = [
  'previousMode',
  'nextMode',
  'scrollBack',
  'scrollForward',
  'confirm',
  'volumeUp',
  'volumeDown',
  'cancel',
  'repeat',
  'pushToTalk',
  'status',
  'powerOff',
] as const;

export const GESTURES = [
  'up',
  'down',
  'left',
  'right',
  'center',
  'hold-up',
  'hold-down',
  'hold-left',
  'hold-right',
  'hold-center',
  'double-center',
  'long-center',
] as const;

export const VOICES: Record<Language, string> = {
  uk: 'uk_UA-ukrainian_tts-medium',
  en: 'en_US-lessac-medium',
};

/** Actions that share a gesture with another action (the service refuses such a mapping). */
export function joystickClashes(joystick: Record<string, string>): string[] {
  const byGesture = new Map<string, string[]>();
  for (const [action, gesture] of Object.entries(joystick)) {
    byGesture.set(gesture, [...(byGesture.get(gesture) ?? []), action]);
  }
  return [...byGesture.values()].filter((actions) => actions.length > 1).flat();
}

export function isWaiting(p: DevicePackage): boolean {
  return p.status === 'Requested';
}
