import { TestBed } from '@angular/core/testing';
import { LocalDatePipe } from './local-date.pipe';
import { translocoTesting } from '../../../testing/i18n';

describe('LocalDatePipe', () => {
  function pipe() {
    vi.useFakeTimers({ now: new Date('2026-12-20T12:00:00Z'), toFake: ['Date'] });
    TestBed.configureTestingModule({ imports: [translocoTesting()], providers: [LocalDatePipe] });
    return TestBed.inject(LocalDatePipe);
  }

  afterEach(() => vi.useRealTimers());

  it('says the day and the time like people do: without the year when it is this one', () => {
    expect(pipe().transform('2026-12-03T10:15:00Z')).toMatch(/^3 грудня о \d\d:15$/);
  });

  it('names another year', () => {
    expect(pipe().transform('2025-12-03T10:15:00Z')).toMatch(/^3 грудня 2025\sр\. о \d\d:15$/);
  });

  it('keeps the year of a bare day and leaves empty values empty', () => {
    const date = pipe();
    expect(date.transform('2026-12-03T10:15:00Z', 'day')).toMatch(/^3 грудня 2026\sр\.$/);
    expect(date.transform(null)).toBe('');
  });
});
