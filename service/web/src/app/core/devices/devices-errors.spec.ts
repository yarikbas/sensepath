import { HttpErrorResponse } from '@angular/common/http';
import { devicesErrorKey } from './devices-errors';

describe('devicesErrorKey', () => {
  const problem = (status: number, code?: string) =>
    new HttpErrorResponse({ status, error: code ? { code } : null });

  it('maps known codes to their own text', () => {
    expect(devicesErrorKey(problem(400, 'InvalidJoystick'))).toBe('devicesErrors.InvalidJoystick');
    expect(devicesErrorKey(problem(409, 'PackageNotReady'))).toBe('devicesErrors.PackageNotReady');
    expect(devicesErrorKey(new HttpErrorResponse({ status: 402, error: new Blob(['{}']) }))).toBe(
      'devicesErrors.SubscriptionRequired',
    );
    expect(devicesErrorKey(problem(402, 'SubscriptionRequired'))).toBe(
      'devicesErrors.SubscriptionRequired',
    );
  });

  it('treats missing and forbidden alike, and network errors separately', () => {
    expect(devicesErrorKey(problem(404))).toBe('common.notFound');
    expect(devicesErrorKey(problem(403))).toBe('common.notFound');
    expect(devicesErrorKey(problem(0))).toBe('common.networkError');
  });

  it('falls back to a general message', () => {
    expect(devicesErrorKey(problem(422, 'Whatever'))).toBe('devicesErrors.Unknown');
    expect(devicesErrorKey(new Error('boom'))).toBe('devicesErrors.Unknown');
  });
});
