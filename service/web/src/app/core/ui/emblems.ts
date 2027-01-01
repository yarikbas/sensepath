/**
 * One emblem for each part of the site, all drawn the way the letter of the logo is: a single thick
 * line with round ends and one yellow dot. Square of 320, line of 34, dot of 34 in radius.
 */
export const EMBLEMS = {
  home: { line: 'M236 72H128a44 44 0 0 0 0 88h64a44 44 0 0 1 0 88H84', dot: [236, 72] },
  set: { line: 'M72 136v64a52 52 0 0 0 52 52h72a52 52 0 0 0 52-52v-64', dot: [160, 120] },
  item: {
    line: 'M168 148a60 60 0 1 1-120 0a60 60 0 1 1 120 0H272V204M216 148V188',
    dot: [108, 148],
  },
  device: {
    line: 'M24 160H76M244 160H296M128 92H192a52 52 0 0 1 52 52v32a52 52 0 0 1-52 52H128a52 52 0 0 1-52-52V144a52 52 0 0 1 52-52',
    dot: [160, 160],
  },
  support: {
    line: 'M84 264V124a52 52 0 0 1 52-52h60a52 52 0 0 1 52 52v36a52 52 0 0 1-52 52H136Z',
    dot: [166, 142],
  },
  person: { line: 'M72 252a88 88 0 0 1 176 0', dot: [160, 96] },
  voice: { line: 'M152 92a96 96 0 0 1 0 136M212 48a158 158 0 0 1 0 224', dot: [84, 160] },
  photos: {
    line: 'M72 116V104a32 32 0 0 1 32-32h12M204 72h12a32 32 0 0 1 32 32v12M248 204v12a32 32 0 0 1-32 32h-12M116 248h-12a32 32 0 0 1-32-32v-12',
    dot: [160, 160],
  },
  training: { line: 'M160 72a88 88 0 1 0 88 88', dot: [222, 98] },
  models: { line: 'M68 168l60 60L232 108', dot: [232, 108] },
  numbers: { line: 'M84 248V200M160 248V152M236 248V96', dot: [236, 84] },
} as const;

export type EmblemName = keyof typeof EMBLEMS;

/** The parts of the site by the name of the page they start with; any other page has the letter. */
const OF_SECTION: Readonly<Record<string, EmblemName>> = {
  configurations: 'set',
  items: 'item',
  device: 'device',
  settings: 'voice',
  siteVoice: 'voice',
  support: 'support',
  ticket: 'support',
  supportQueue: 'support',
  supportAnswer: 'support',
  supportHistory: 'support',
  supportKnowledge: 'support',
  adminSupport: 'support',
  profile: 'person',
  adminUsers: 'person',
  datasets: 'photos',
  labeling: 'photos',
  labelingHistory: 'photos',
  labelingPhoto: 'photos',
  labelingFix: 'photos',
  training: 'training',
  models: 'models',
  trainedModel: 'models',
  adminModels: 'models',
  admin: 'numbers',
  adminStats: 'numbers',
  prices: 'numbers',
};

export const emblemOf = (page: string, section: string): EmblemName =>
  OF_SECTION[page] ?? OF_SECTION[section] ?? 'home';
