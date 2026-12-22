import { HttpErrorResponse } from '@angular/common/http';
import { catalogErrorKey } from './catalog-errors';

const problem = (status: number, code?: string) =>
  new HttpErrorResponse({ status, error: code ? { code } : null });

describe('catalogErrorKey', () => {
  it('uses the code the catalog sends when we have a text for it', () => {
    expect(catalogErrorKey(problem(409, 'ClassKeyTaken'))).toBe('catalogErrors.ClassKeyTaken');
    expect(catalogErrorKey(problem(400, 'FileTooLarge'))).toBe('catalogErrors.FileTooLarge');
  });

  it('treats missing and foreign items alike, so nothing leaks', () => {
    expect(catalogErrorKey(problem(404, 'NotFound'))).toBe('common.notFound');
    expect(catalogErrorKey(problem(403, 'Forbidden'))).toBe('common.notFound');
  });

  it('reports network and server failures as a temporary outage', () => {
    expect(catalogErrorKey(problem(0))).toBe('common.networkError');
    expect(catalogErrorKey(problem(502))).toBe('common.networkError');
  });

  it('falls back to a generic text', () => {
    expect(catalogErrorKey(problem(400, 'SomethingNew'))).toBe('catalogErrors.Unknown');
    expect(catalogErrorKey(new Error('boom'))).toBe('catalogErrors.Unknown');
  });

  it('knows the labeling refusals', () => {
    for (const code of [
      'NoClasses',
      'NoPhotos',
      'PhotosProcessing',
      'WrongStatus',
      'InvalidNote',
    ]) {
      expect(catalogErrorKey(problem(400, code))).toBe(`catalogErrors.${code}`);
    }
  });
});
