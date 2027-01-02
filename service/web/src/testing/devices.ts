import {
  Configuration,
  DeviceConfig,
  DevicePackage,
  DeviceSettings,
  Device,
  PublishedModel,
} from '../app/core/devices/devices.models';

/** Sample devices service answers shared by the tests. */
export const SETTINGS: DeviceSettings = {
  language: 'uk',
  voice: 'uk_UA-ukrainian_tts-medium',
  speechRate: 1,
  volume: 80,
  uncertainty: 'words',
  confidenceThreshold: 0.5,
  direction: 'sides',
  activeClasses: [],
  joystick: {
    previousMode: 'up',
    nextMode: 'down',
    scrollBack: 'left',
    scrollForward: 'right',
    confirm: 'center',
    volumeUp: 'hold-up',
    volumeDown: 'hold-down',
    cancel: 'hold-left',
    repeat: 'hold-right',
    pushToTalk: 'hold-center',
    status: 'double-center',
    powerOff: 'long-center',
  },
};

export const CONFIG: DeviceConfig = {
  version: 1,
  settings: SETTINGS,
  createdAt: '2026-12-10T09:00:00Z',
};

export const DEVICE: Device = {
  id: 'dev1',
  name: 'Окуляри',
  pairedAt: '2026-12-10T09:30:00Z',
  lastSeenAt: '2026-12-10T10:00:00Z',
  revoked: false,
  installedPackageId: null,
};

export const PUBLISHED: PublishedModel = {
  id: 'm1',
  name: 'Гроші (v3)',
  title: 'Гроші',
  purpose: 'Shop',
  author: 'Олена',
  mine: false,
  quality: {
    photos: 40,
    items: [
      { label: 'uah-100', objects: 40, found: 36, named: 38 },
      { label: 'uah-500', objects: 20, found: 9, named: 12 },
    ],
  },
  version: 3,
  labels: ['uah-100', 'uah-500'],
  hasBlob: true,
  publishedAt: '2026-12-10T08:00:00Z',
};

export const PACKAGE: DevicePackage = {
  id: 'p1',
  modelId: 'm1',
  modelName: 'Гроші',
  modelVersion: 3,
  configVersion: 1,
  personalItems: [{ id: 'k', readyAt: '2026-12-10T09:00:00Z' }],
  status: 'Ready',
  sizeBytes: 2_500_000,
  sha256: 'ab'.repeat(32),
  error: null,
  requestedAt: '2026-12-10T10:00:00Z',
  readyAt: '2026-12-10T10:00:05Z',
};

export const CONFIGURATION: Configuration = {
  id: 'c1',
  name: 'Дім',
  modelId: 'm1',
  modelName: 'Гроші (v3)',
  things: ['keys', 'cup'],
  items: [{ itemId: 'i1', classKey: 'keys' }],
  revision: 2,
  updatedAt: '2026-12-25T10:00:00Z',
  training: null,
  unknown: [],
};
