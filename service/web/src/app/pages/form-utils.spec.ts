import { HttpErrorResponse } from '@angular/common/http';
import { billingErrorKey } from '../core/billing/billing-errors';
import { catalogErrorKey } from '../core/catalog/catalog-errors';
import { devicesErrorKey } from '../core/devices/devices-errors';
import { supportErrorKey } from '../core/support/support-errors';
import { trainingErrorKey } from '../core/training/training-errors';

describe('commonErrorKey', () => {
  const sections = [
    { section: 'billing', key: billingErrorKey },
    { section: 'catalog', key: catalogErrorKey },
    { section: 'devices', key: devicesErrorKey },
    { section: 'support', key: supportErrorKey },
    { section: 'training', key: trainingErrorKey },
  ];

  for (const { section, key } of sections) {
    it(`gives ${section} the shared texts for a simultaneous change and for no connection`, () => {
      const conflict = new HttpErrorResponse({ status: 409, error: { code: 'Conflict' } });

      expect(key(conflict)).toBe('common.conflict');
      expect(key(new HttpErrorResponse({ status: 0 }))).toBe('common.networkError');
    });
  }
});
