import { TestBed } from '@angular/core/testing';
import { LocalDatePipe } from './local-date.pipe';
import { translocoTesting } from '../../../testing/i18n';

describe('LocalDatePipe', () => {
  it('formats a timestamp for the active language and leaves empty values empty', () => {
    TestBed.configureTestingModule({ imports: [translocoTesting()], providers: [LocalDatePipe] });
    const pipe = TestBed.inject(LocalDatePipe);
    const expected = new Intl.DateTimeFormat('uk', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date('2026-12-03T10:15:00Z'));
    expect(pipe.transform('2026-12-03T10:15:00Z')).toBe(expected);
    expect(pipe.transform(null)).toBe('');
  });
});
