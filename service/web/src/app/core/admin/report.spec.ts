import { PeriodChoice, isPeriod, periodOf, reportCsv, todayUtc } from './report';

describe('the period of the admin report', () => {
  const today = '2026-12-24';

  it.each<[PeriodChoice, string, string]>([
    ['week', '2026-12-18', '2026-12-24'],
    ['days30', '2026-11-25', '2026-12-24'],
    ['thisMonth', '2026-12-01', '2026-12-24'],
    ['lastMonth', '2026-11-01', '2026-11-30'],
    ['year', '2025-12-25', '2026-12-24'],
  ])('%s is %s to %s', (choice, from, to) => {
    expect(periodOf(choice, today)).toEqual({ from, to });
  });

  it('finds the last month in January, too', () => {
    expect(periodOf('lastMonth', '2027-01-05')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('counts days as the services do, in UTC', () => {
    expect(todayUtc(new Date('2026-12-25T01:30:00+02:00'))).toBe('2026-12-24');
  });

  it.each([
    ['2026-12-01', '2026-12-24', true],
    ['2026-12-24', '2026-12-24', true],
    ['2025-12-24', '2026-12-24', true],
    ['2025-12-23', '2026-12-24', false],
    ['2026-12-02', '2026-12-01', false],
    ['2026-12-24', '2026-12-25', false],
    ['', '2026-12-24', false],
    ['2026-12-01', '', false],
  ])('from "%s" to "%s": %s', (from, to, ok) => {
    expect(isPeriod({ from, to }, today)).toBe(ok);
  });
});

describe('reportCsv', () => {
  const day = (d: string, value: number) => ({ day: d, value });
  const columns = [
    { name: 'Реєстрації', money: false, points: [day('2026-12-01', 1), day('2026-12-02', 0)] },
    {
      name: 'Дохід "Pro"; $',
      money: true,
      points: [day('2026-12-01', 1550), day('2026-12-02', 5)],
    },
  ];

  it('opens as a table in a Ukrainian Excel', () => {
    expect(reportCsv(columns, { day: 'День', total: 'Разом' }, 'uk')).toBe(
      '\uFEFFДень;Реєстрації;"Дохід ""Pro""; $"\r\n' +
        '2026-12-01;1;15,50\r\n' +
        '2026-12-02;0;0,05\r\n' +
        'Разом;1;15,55\r\n',
    );
  });

  it('opens as a table in an English Excel', () => {
    expect(reportCsv(columns, { day: 'Day', total: 'Total' }, 'en')).toBe(
      '\uFEFFDay,Реєстрації,"Дохід ""Pro""; $"\r\n' +
        '2026-12-01,1,15.50\r\n' +
        '2026-12-02,0,0.05\r\n' +
        'Total,1,15.55\r\n',
    );
  });
});
