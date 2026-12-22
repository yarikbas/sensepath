import { Role } from './auth.models';
import { AuthService } from './auth.service';

/**
 * Who sees which part of the site: the menu, the routes and the voice commands all ask here.
 * The gateway and every service check the same split again (docs/architecture.md, section 2).
 */
export const ACCESS = {
  datasets: ['user', 'helper'],
  starter: ['helper'],
  training: ['helper', 'admin'],
  models: ['helper', 'admin'],
  settings: ['user'],
  devices: ['user'],
  packages: ['user'],
  billing: ['user', 'helper'],
  support: ['user', 'helper', 'annotator'],
  labeling: ['annotator', 'admin'],
  review: ['admin'],
  supportQueue: ['support', 'admin'],
  users: ['support', 'admin'],
  admin: ['admin'],
} as const satisfies Record<string, readonly Role[]>;

export type Area = keyof typeof ACCESS;

/** Roles people choose for themselves; the others are given by an admin. */
export const SELF_CHOSEN = ['user', 'helper'] as const satisfies readonly Role[];

type Roles = Pick<AuthService, 'hasAnyRole'>;

export const canOpen = (auth: Roles, area: Area): boolean => auth.hasAnyRole(ACCESS[area]);

/** Someone who only uses a device keeps just personal items, so the site says "my things", not "datasets". */
export const keepsOnlyItems = (auth: Roles): boolean =>
  auth.hasAnyRole(['user']) && !auth.hasAnyRole(['helper']);
