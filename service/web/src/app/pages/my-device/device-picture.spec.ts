import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/i18n';
import { LoadState } from '../../core/devices/loaded';
import { DevicePicture } from './device-picture';

describe('DevicePicture', () => {
  async function marks(state: LoadState) {
    TestBed.configureTestingModule({ imports: [translocoTesting()] });
    const fixture = TestBed.createComponent(DevicePicture);
    fixture.componentRef.setInput('state', state);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.getAttribute('aria-hidden')).toBe('true');
    return [...el.querySelectorAll('li')].map((li) => li.className);
  }

  it('marks how far the configuration has got', async () => {
    expect(await marks('waiting')).toEqual(['passed', 'now', '']);
  });

  it('draws only the device when nothing is on its way to it', async () => {
    expect(await marks('failed')).toEqual([]);
  });
});
