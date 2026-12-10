import { joystickClashes } from './devices.models';
import { SETTINGS } from '../../../testing/devices';

describe('joystickClashes', () => {
  it('is empty when every action has its own gesture', () => {
    expect(joystickClashes(SETTINGS.joystick)).toEqual([]);
  });

  it('names every action that shares a gesture', () => {
    const joystick = { ...SETTINGS.joystick, repeat: 'up' };
    expect(joystickClashes(joystick).sort()).toEqual(['previousMode', 'repeat']);
  });
});
