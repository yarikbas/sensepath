import { Area } from '../auth/access';

/** Pages the assistant can send a person to: the end of the `pages.*` title key and the address. */
export const PAGES = {
  datasetNew: '/datasets/new',
  datasets: '/datasets',
  starter: '/datasets/starter',
  training: '/training',
  trainingPlace: '/settings/training',
  models: '/models',
  settings: '/settings',
  devices: '/devices',
  packages: '/packages',
  billing: '/billing',
  support: '/support',
  profile: '/profile',
  deleteAccount: '/profile/delete',
  setPassword: '/set-password',
  mode: '/settings/mode',
  login: '/login',
  register: '/register',
} as const;

export type PageId = keyof typeof PAGES;

/** Who can open each page: a part of the site, everybody who has signed in, or only those who have not. */
export const PAGE_ACCESS: Record<PageId, Area | 'signedIn' | 'guest'> = {
  datasetNew: 'datasets',
  datasets: 'datasets',
  starter: 'starter',
  training: 'training',
  trainingPlace: 'training',
  models: 'models',
  settings: 'settings',
  devices: 'devices',
  packages: 'packages',
  billing: 'billing',
  support: 'support',
  profile: 'signedIn',
  deleteAccount: 'signedIn',
  setPassword: 'signedIn',
  mode: 'signedIn',
  login: 'guest',
  register: 'guest',
};

/**
 * The prepared questions by topic, each with the page where the thing is done.
 * The texts are in the language file under `assistant.questions`.
 */
export const TOPICS: Record<string, Record<string, PageId | null>> = {
  start: {
    whatIs: null,
    start: 'packages',
    register: 'register',
    spokenPassword: 'login',
    password: 'login',
    noLetter: 'login',
    recognises: 'starter',
    notYet: null,
    safety: null,
  },
  voice: {
    voice: null,
    dictation: null,
    readAloud: null,
    noVoice: null,
    shortcuts: null,
    micPrivacy: null,
  },
  data: {
    personalItem: 'datasetNew',
    dataset: null,
    createDataset: 'datasetNew',
    starter: 'starter',
    photos: 'datasets',
    photoPrivacy: null,
    deleteDataset: 'datasets',
    labeling: 'datasets',
    review: 'datasets',
  },
  training: {
    train: 'training',
    trainingTime: 'training',
    trainingPlace: 'trainingPlace',
    epochs: 'training',
    metrics: 'models',
    publish: 'models',
    shareModel: 'models',
  },
  device: {
    package: null,
    buildPackage: 'packages',
    offlineInstall: 'packages',
    pairDevice: 'devices',
    lostDevice: 'devices',
    deviceControl: 'settings',
    deviceVoice: null,
    settings: 'settings',
    settingsNotApplied: 'packages',
    deviceSilent: 'settings',
    threshold: 'settings',
    offline: null,
  },
  account: {
    price: 'billing',
    expired: 'billing',
    cancelSubscription: 'billing',
    payOther: 'billing',
    discount: 'billing',
    testPayment: null,
    support: 'support',
    deleteAccount: 'deleteAccount',
  },
};

export const QUESTION_PAGES: Record<string, PageId | null> = Object.assign(
  {},
  ...Object.values(TOPICS),
);

/** What people ask most on each page, by the end of its `pages.*` title key. */
export const PAGE_QUESTIONS: Record<string, readonly string[]> = {
  home: ['start', 'whatIs', 'voice', 'personalItem'],
  login: ['spokenPassword', 'noLetter', 'register'],
  confirm: ['spokenPassword', 'noLetter'],
  register: ['register', 'noLetter', 'safety', 'photoPrivacy'],
  setPassword: ['noLetter', 'password'],
  deleteAccount: ['deleteAccount', 'photoPrivacy'],
  profile: ['deleteAccount', 'photoPrivacy'],
  datasets: ['personalItem', 'dataset', 'starter', 'review'],
  datasetNew: ['personalItem', 'createDataset', 'starter'],
  items: ['personalItem', 'recognises', 'photoPrivacy'],
  itemNew: ['personalItem', 'photoPrivacy'],
  item: ['personalItem', 'photos', 'photoPrivacy'],
  datasetEdit: ['labeling', 'dataset'],
  dataset: ['photos', 'photoPrivacy', 'labeling', 'deleteDataset'],
  starter: ['starter', 'recognises', 'train'],
  training: ['train', 'trainingTime', 'epochs', 'trainingPlace'],
  trainingJob: ['trainingTime', 'metrics'],
  models: ['metrics', 'publish', 'shareModel', 'buildPackage'],
  settings: ['settings', 'settingsNotApplied', 'threshold', 'deviceControl'],
  trainingPlace: ['trainingPlace', 'trainingTime'],
  devices: ['pairDevice', 'lostDevice', 'deviceControl', 'deviceVoice'],
  packages: ['buildPackage', 'package', 'offlineInstall', 'publish'],
  billing: ['price', 'expired', 'discount', 'payOther'],
  testPayment: ['testPayment'],
  support: ['support', 'noVoice', 'settingsNotApplied'],
};
