import { ACCESS, Area } from '../auth/access';
import { Role } from '../auth/auth.models';

export interface PlaceOnSite {
  path: string;
  /** The modes that have the page; `guest` before signing in, `all` for everybody who has signed in. */
  modes: readonly Role[] | 'guest' | 'all';
}

const page = (path: string, area: Area): PlaceOnSite => ({ path, modes: ACCESS[area] });

/** Pages the assistant can send a person to, by the end of the `pages.*` title key. */
export const PAGES = {
  items: { path: '/datasets', modes: ['user'] },
  itemNew: { path: '/datasets/new', modes: ['user'] },
  datasets: { path: '/datasets', modes: ['helper'] },
  datasetNew: { path: '/datasets/new', modes: ['helper'] },
  starter: page('/datasets/starter', 'starter'),
  training: page('/training', 'training'),
  trainingPlace: page('/settings/training', 'training'),
  models: page('/models', 'models'),
  settings: page('/settings', 'settings'),
  devices: page('/devices', 'devices'),
  packages: page('/packages', 'packages'),
  billing: page('/billing', 'billing'),
  support: page('/support', 'support'),
  labeling: page('/labeling', 'labeling'),
  reviewQueue: page('/review', 'review'),
  mode: { path: '/settings/mode', modes: 'all' },
  profile: { path: '/profile', modes: 'all' },
  login: { path: '/login', modes: 'guest' },
  register: { path: '/register', modes: 'guest' },
} as const satisfies Record<string, PlaceOnSite>;

export type PageId = keyof typeof PAGES;

/**
 * The prepared questions by topic, each with the page where the thing is done. If modes do it on
 * different pages, all of them are named; the first one that is open now is offered.
 * The texts are in the language file under `assistant.questions`.
 */
export const TOPICS: Record<string, Record<string, readonly PageId[]>> = {
  start: {
    whatIs: [],
    start: ['packages'],
    register: ['register'],
    password: ['login'],
    noLetter: ['login'],
    changeMode: ['mode'],
    becomeHelper: ['mode'],
    recognises: ['settings', 'starter'],
    notYet: [],
    safety: [],
  },
  voice: {
    voice: [],
    dictation: [],
    readAloud: [],
    noVoice: [],
    shortcuts: [],
    micPrivacy: [],
  },
  data: {
    personalItem: ['itemNew'],
    dataset: ['datasets'],
    createDataset: ['datasetNew'],
    starter: ['starter'],
    photos: ['items', 'datasets'],
    photoPrivacy: [],
    deleteDataset: ['items', 'datasets'],
    labeling: ['datasets', 'labeling'],
    review: ['datasets', 'reviewQueue'],
  },
  training: {
    train: ['training'],
    trainingTime: ['training'],
    trainingPlace: ['trainingPlace'],
    epochs: ['training'],
    metrics: ['models'],
    publish: ['models'],
    shareModel: ['models'],
  },
  device: {
    package: ['packages'],
    buildPackage: ['packages'],
    offlineInstall: ['packages'],
    pairDevice: ['devices'],
    lostDevice: ['devices'],
    deviceControl: ['settings'],
    deviceVoice: [],
    settings: ['settings'],
    settingsNotApplied: ['packages'],
    deviceSilent: ['settings'],
    threshold: ['settings'],
    offline: [],
  },
  account: {
    price: ['billing'],
    expired: ['billing'],
    cancelSubscription: ['billing'],
    payOther: ['billing'],
    discount: ['billing'],
    testPayment: [],
    support: ['support'],
    deleteAccount: ['profile'],
  },
};

export const QUESTION_PAGES: Record<string, readonly PageId[]> = Object.assign(
  {},
  ...Object.values(TOPICS),
);

/** What people ask most on each page, by the end of its `pages.*` title key. */
export const PAGE_QUESTIONS: Record<string, readonly string[]> = {
  home: ['start', 'whatIs', 'voice', 'changeMode'],
  login: ['password', 'noLetter', 'register'],
  register: ['register', 'noLetter', 'safety', 'photoPrivacy'],
  setPassword: ['noLetter', 'password'],
  profile: ['password', 'deleteAccount', 'changeMode', 'photoPrivacy'],
  mode: ['changeMode', 'becomeHelper'],
  items: ['personalItem', 'photos', 'deleteDataset'],
  itemNew: ['personalItem', 'photos'],
  itemEdit: ['personalItem', 'photos'],
  item: ['photos', 'photoPrivacy', 'deleteDataset', 'buildPackage'],
  datasets: ['dataset', 'createDataset', 'starter', 'review'],
  datasetNew: ['createDataset', 'starter', 'dataset'],
  datasetEdit: ['labeling', 'dataset'],
  dataset: ['photos', 'photoPrivacy', 'labeling', 'deleteDataset'],
  starter: ['starter', 'recognises', 'train'],
  training: ['train', 'trainingTime', 'epochs', 'trainingPlace'],
  trainingJob: ['trainingTime', 'metrics'],
  models: ['metrics', 'publish', 'shareModel'],
  settings: ['settings', 'settingsNotApplied', 'threshold', 'deviceControl'],
  trainingPlace: ['trainingPlace', 'trainingTime'],
  devices: ['pairDevice', 'lostDevice', 'deviceControl', 'deviceVoice'],
  packages: ['buildPackage', 'package', 'offlineInstall', 'settingsNotApplied'],
  billing: ['price', 'expired', 'discount', 'payOther'],
  testPayment: ['testPayment'],
  support: ['support', 'noVoice', 'changeMode'],
  labeling: ['labeling'],
};
