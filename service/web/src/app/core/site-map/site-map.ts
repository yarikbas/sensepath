import { Injectable, inject, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { ACCESS, Area, canOpen, modesWith } from '../auth/access';
import { Role } from '../auth/auth.models';
import { AuthService } from '../auth/auth.service';

interface Page {
  path: string;
  /** Who can open it: a part of the site, everybody who has signed in, only those who have not, or all. */
  access: Area | 'signedIn' | 'guest' | 'anyone';
}

/** The pages a person can be sent to, by the end of their `pages.*` title key. */
export const PAGES = {
  home: { path: '/', access: 'anyone' },
  login: { path: '/login', access: 'guest' },
  register: { path: '/register', access: 'guest' },
  setPassword: { path: '/set-password', access: 'anyone' },
  profile: { path: '/profile', access: 'signedIn' },
  mode: { path: '/settings/mode', access: 'signedIn' },
  siteVoice: { path: '/profile/voice', access: 'signedIn' },
  deleteAccount: { path: '/profile/delete', access: 'signedIn' },
  billing: { path: '/billing', access: 'billing' },
  support: { path: '/support', access: 'support' },
  device: { path: '/device', access: 'settings' },
  community: { path: '/device/community', access: 'packages' },
  model: { path: '/device/model', access: 'packages' },
  items: { path: '/device/model/items', access: 'settings' },
  addItems: { path: '/device/model/add', access: 'settings' },
  provided: { path: '/device/model/add/provided', access: 'settings' },
  itemNew: { path: '/datasets/new', access: 'settings' },
  settings: { path: '/settings', access: 'settings' },
  devices: { path: '/devices', access: 'devices' },
  packages: { path: '/packages', access: 'packages' },
  datasets: { path: '/datasets', access: 'starter' },
  datasetNew: { path: '/datasets/new', access: 'starter' },
  starter: { path: '/datasets/starter', access: 'starter' },
  training: { path: '/training', access: 'training' },
  trainingPlace: { path: '/settings/training', access: 'trainingPlace' },
  models: { path: '/models', access: 'training' },
  labeling: { path: '/labeling', access: 'labeling' },
  labelingHistory: { path: '/labeling/history', access: 'labeling' },
  supportQueue: { path: '/support-queue', access: 'supportQueue' },
  supportAnswer: { path: '/support-queue/answer', access: 'supportQueue' },
  supportHistory: { path: '/support-queue/history', access: 'supportQueue' },
  supportKnowledge: { path: '/support-queue/knowledge', access: 'supportQueue' },
  adminUsers: { path: '/admin/users', access: 'users' },
  admin: { path: '/admin', access: 'admin' },
  adminModels: { path: '/admin/models', access: 'admin' },
  prices: { path: '/admin/prices', access: 'admin' },
  adminSupport: { path: '/admin/support', access: 'admin' },
  adminStats: { path: '/admin/statistics', access: 'admin' },
} as const satisfies Record<string, Page>;

export type PageId = keyof typeof PAGES;

/** What a person can choose on a page: another page or, in the profile, to sign out. */
export type Choice = PageId | 'logout';

/** The menu of each mode, and with it the choices of the home page. */
const MENU: Record<Role | 'guest', readonly PageId[]> = {
  guest: ['register', 'login'],
  user: ['device', 'support', 'profile'],
  helper: ['datasets', 'training', 'models', 'support', 'profile'],
  annotator: ['labeling', 'labelingHistory', 'support', 'profile'],
  support: ['supportQueue', 'supportHistory', 'supportKnowledge', 'adminUsers', 'profile'],
  admin: ['admin', 'adminUsers', 'adminModels', 'prices', 'profile'],
};

/** Those who come to work start at once with their work; the others have the home page. */
export const START: Partial<Record<Role, PageId>> = {
  annotator: 'labeling',
  support: 'supportQueue',
  admin: 'admin',
};

/** Pages that lead further. A person who listens remembers up to five choices, so no more on a page. */
const INSIDE: Partial<Record<PageId, readonly Choice[]>> = {
  device: ['community', 'model', 'settings', 'devices', 'packages'],
  model: ['items', 'addItems'],
  addItems: ['itemNew', 'provided'],
  profile: ['billing', 'mode', 'siteVoice', 'deleteAccount', 'logout'],
  supportQueue: ['supportAnswer'],
  admin: ['adminSupport', 'adminStats'],
};

/** Pages of one thing belong to the list they are opened from; the first one that this person can open. */
const LISTS: Record<string, readonly PageId[]> = {
  dataset: ['datasets'],
  datasetNew: ['datasets'],
  datasetEdit: ['datasets'],
  starter: ['datasets'],
  item: ['items'],
  itemEdit: ['items'],
  trainingJob: ['training'],
  trainingPlace: ['training', 'adminModels'],
  trainedModel: ['models', 'adminModels'],
  labelingPhoto: ['labeling'],
  labelingFix: ['labelingHistory'],
  ticket: ['support'],
  testPayment: ['billing'],
};

/** With a device a person has items where a helper has datasets. */
const SAME_FOR_USER: Partial<Record<PageId, PageId>> = {
  datasets: 'items',
  datasetNew: 'itemNew',
};

type Visitor = Pick<AuthService, 'isAuthenticated' | 'mode' | 'hasAnyRole'>;

export function canSee(auth: Visitor, page: PageId): boolean {
  const { access } = PAGES[page];
  switch (access) {
    case 'anyone':
      return true;
    case 'guest':
      return !auth.isAuthenticated();
    case 'signedIn':
      return auth.isAuthenticated();
    default:
      return auth.isAuthenticated() && canOpen(auth, access);
  }
}

/** The modes this person can switch to that have a part of the site with this page. */
export function modesOf(auth: Pick<AuthService, 'roles'>, page: PageId): Role[] {
  const { access }: Page = PAGES[page];
  return isArea(access) ? modesWith(auth, access) : [];
}

const isArea = (access: Page['access']): access is Area => Object.hasOwn(ACCESS, access);

/** This page, the one that does the same in the current mode, or null when there is none. */
export function pageFor(auth: Visitor, page: PageId): PageId | null {
  const other = SAME_FOR_USER[page];
  return canSee(auth, page) ? page : other && canSee(auth, other) ? other : null;
}

export function choicesOf(auth: Visitor, page: string): readonly Choice[] {
  if (page === 'home') {
    return MENU[(auth.isAuthenticated() && auth.mode()) || 'guest'];
  }
  return (INSIDE[page as PageId] ?? []).filter((c) => c === 'logout' || canSee(auth, c));
}

/** The page one level up, or null for the home page and the pages of the menu. */
export function parentOf(auth: Visitor, page: string): PageId | null {
  const list = LISTS[page]?.find((p) => canSee(auth, p));
  const holder = (Object.keys(INSIDE) as PageId[]).find(
    (p) => canSee(auth, p) && INSIDE[p]!.includes(page as Choice),
  );
  return list ?? holder ?? null;
}

/** The page of the menu under which this one is. */
export function sectionOf(auth: Visitor, page: string): string {
  const parent = parentOf(auth, page);
  return parent ? sectionOf(auth, parent) : page;
}

export const titleOf = (choice: Choice): string =>
  choice === 'logout' ? 'app.logout' : `pages.${choice}`;

/**
 * The page that is open now. Every route has its title key, e.g. `pages.devices`, and this is the
 * end of that key.
 */
@Injectable({ providedIn: 'root' })
export class OpenPage {
  private readonly router = inject(Router);
  private readonly current = signal(this.find());
  private readonly currentPart = signal(this.findPart());

  readonly id = this.current.asReadonly();
  /** A page shows one thing at a time: the part that is open, or null for the list of its parts. */
  readonly part = this.currentPart.asReadonly();

  constructor() {
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe(() => {
      this.current.set(this.find());
      this.currentPart.set(this.findPart());
    });
  }

  private find(): string {
    let route = this.router.routerState.snapshot.root;
    while (route.firstChild) {
      route = route.firstChild;
    }
    return (route.title ?? 'pages.home').replace('pages.', '');
  }

  private findPart(): string | null {
    return this.router.routerState.snapshot.root.queryParamMap.get(PART);
  }
}

/** The query parameter with the open part of a page, so that "back" of the browser closes it. */
export const PART = 'part';

/** What a person takes for one page: its address with the part that is open, without the rest. */
export function screenOf(url: string): string {
  const [path, query = ''] = url.split('#')[0].split('?');
  const part = new URLSearchParams(query).get(PART);
  return part ? `${path}?${PART}=${part}` : path;
}
