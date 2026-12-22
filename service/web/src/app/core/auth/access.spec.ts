import { ACCESS, Area, canOpen, keepsOnlyItems } from './access';
import { Role } from './auth.models';
import { fakeAuth } from '../../../testing/auth';

describe('access by role', () => {
  const areas = (...roles: Role[]) =>
    (Object.keys(ACCESS) as Area[]).filter((a) => canOpen(fakeAuth(...roles), a));

  it('gives every role only what it works with', () => {
    expect(areas('user')).toEqual([
      'datasets',
      'settings',
      'devices',
      'packages',
      'billing',
      'support',
    ]);
    expect(areas('helper')).toEqual([
      'datasets',
      'starter',
      'training',
      'models',
      'billing',
      'support',
    ]);
    expect(areas('annotator')).toEqual(['support', 'labeling']);
    expect(areas('support')).toEqual(['supportQueue', 'users']);
    expect(areas('admin')).toEqual([
      'training',
      'models',
      'labeling',
      'review',
      'supportQueue',
      'users',
      'admin',
    ]);
  });

  it('calls datasets "things" only for people who do not train models', () => {
    expect(keepsOnlyItems(fakeAuth('user'))).toBe(true);
    expect(keepsOnlyItems(fakeAuth('user', 'helper'))).toBe(false);
    expect(keepsOnlyItems(fakeAuth('admin'))).toBe(false);
  });
});
