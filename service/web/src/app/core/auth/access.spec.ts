import { ACCESS, Area, canOpen, modesWith } from './access';
import { Role } from './auth.models';
import { fakeAuth } from '../../../testing/auth';

describe('access by role', () => {
  const areas = (mode: Role) =>
    (Object.keys(ACCESS) as Area[]).filter((a) => canOpen(fakeAuth(mode), a));

  it('shows in every mode only what it works with', () => {
    expect(areas('user')).toEqual(['devices', 'billing', 'support']);
    expect(areas('helper')).toEqual([
      'datasets',
      'training',
      'trainingPlace',
      'models',
      'billing',
      'support',
    ]);
    expect(areas('annotator')).toEqual(['support', 'labeling']);
    expect(areas('support')).toEqual(['supportQueue', 'users']);
    expect(areas('admin')).toEqual(['trainingPlace', 'models', 'users', 'admin']);
  });

  it('knows in which of the person’s modes a page is', () => {
    expect(modesWith(fakeAuth('user'), 'training')).toEqual(['helper']);
    expect(modesWith(fakeAuth('user', 'admin'), 'models')).toEqual(['helper', 'admin']);
    expect(modesWith(fakeAuth('user'), 'labeling')).toEqual([]);
  });
});
