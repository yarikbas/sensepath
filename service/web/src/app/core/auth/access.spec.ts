import { ACCESS, Area, canOpen, keepsOnlyItems, modesWith } from './access';
import { Role } from './auth.models';
import { fakeAuth } from '../../../testing/auth';

describe('access by role', () => {
  const areas = (mode: Role) =>
    (Object.keys(ACCESS) as Area[]).filter((a) => canOpen(fakeAuth(mode), a));

  it('shows in every mode only what it works with', () => {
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

  it('knows in which of the person’s modes a page is', () => {
    expect(modesWith(fakeAuth('user'), 'training')).toEqual(['helper']);
    expect(modesWith(fakeAuth('user', 'admin'), 'training')).toEqual(['helper', 'admin']);
    expect(modesWith(fakeAuth('user'), 'review')).toEqual([]);
  });

  it('calls datasets "things" only in the mode for device users', () => {
    expect(keepsOnlyItems(fakeAuth('user'))).toBe(true);
    expect(keepsOnlyItems(fakeAuth('helper', 'user'))).toBe(false);
    expect(keepsOnlyItems(fakeAuth('admin'))).toBe(false);
  });
});
