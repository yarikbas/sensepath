import { Role } from './auth.models';
import { AuthService } from './auth.service';

/**
 * Who sees which part of the site: the menu, the routes and the voice commands all ask here.
 * The gateway and every service check the same split again (docs/architecture.md, section 2).
 */
export const ACCESS = {
  datasets: ['user', 'helper'],
  starter: ['helper'],
  training: ['helper'],
  /** Admins connect the computer that trains for everybody. */
  trainingPlace: ['helper', 'admin'],
  models: ['helper', 'admin'],
  settings: ['user'],
  devices: ['user'],
  packages: ['user'],
  billing: ['user', 'helper'],
  support: ['user', 'helper', 'annotator'],
  labeling: ['annotator'],
  supportQueue: ['support', 'admin'],
  users: ['support', 'admin'],
  admin: ['admin'],
} as const satisfies Record<string, readonly Role[]>;

export type Area = keyof typeof ACCESS;

/** Everybody may switch to these modes; the others need a role given by an admin. */
export const SELF_CHOSEN = ['user', 'helper'] as const satisfies readonly Role[];

/** The site works in one mode at a time, so nobody meets the pages of their other roles. In the order they are offered. */
export const SITE_MODES: readonly Role[] = ['user', 'helper', 'annotator', 'support', 'admin'];

/** Helpers and annotators see the screen, so nobody talks to them. */
export const assistantIn = (mode: Role | null): boolean =>
  mode !== 'helper' && mode !== 'annotator';

type Owner = Pick<AuthService, 'roles'>;

/** The modes this person can switch to. */
export const offeredModes = (auth: Owner): Role[] =>
  SITE_MODES.filter(
    (m) => (SELF_CHOSEN as readonly Role[]).includes(m) || auth.roles().includes(m),
  );

/** Of those, the ones that have this part of the site. */
export const modesWith = (auth: Owner, area: Area): Role[] =>
  offeredModes(auth).filter((m) => (ACCESS[area] as readonly Role[]).includes(m));

type Roles = Pick<AuthService, 'hasAnyRole'>;

export const canOpen = (auth: Roles, area: Area): boolean => auth.hasAnyRole(ACCESS[area]);

/** With a device a person keeps just personal items, so the site says "my things", not "datasets". */
export const keepsOnlyItems = (auth: Roles): boolean => auth.hasAnyRole(['user']);
