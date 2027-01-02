import { TestBed } from '@angular/core/testing';
import { Letter } from './letter';

describe('Letter', () => {
  const create = () => {
    TestBed.resetTestingModule();
    return TestBed.inject(Letter);
  };

  beforeEach(() => localStorage.clear());
  afterEach(() => vi.useRealTimers());

  it('is still known after the tab was closed, until the words expire', () => {
    create().keep('code-1', 'olena@example.com');
    expect(create().sent()).toMatchObject({ codeId: 'code-1', email: 'olena@example.com' });

    vi.setSystemTime(Date.now() + 15 * 60_000);
    expect(create().sent()).toBeNull();
  });

  it('is forgotten once it was used', () => {
    const letter = create();
    letter.keep('code-1', 'olena@example.com');
    letter.forget();
    expect(letter.sent()).toBeNull();
    expect(create().sent()).toBeNull();
  });

  it('ignores a damaged note', () => {
    localStorage.setItem('sensepath.letter', '{');
    expect(create().sent()).toBeNull();
  });

  it('says that the words ran out while the page was open', () => {
    vi.useFakeTimers();
    const letter = create();
    letter.keep('code-1', 'olena@example.com');

    vi.advanceTimersByTime(15 * 60_000);

    expect(letter.sent()).toBeNull();
    expect(letter.expired()).toBe(true);
    letter.keep('code-2', 'olena@example.com');
    expect(letter.expired()).toBe(false);
  });

  it('keeps the newer letter that another tab asked for when the older one runs out', () => {
    vi.useFakeTimers();
    const letter = create();
    letter.keep('code-1', 'olena@example.com');
    vi.advanceTimersByTime(5 * 60_000);
    localStorage.setItem(
      'sensepath.letter',
      JSON.stringify({ codeId: 'code-2', email: 'olena@example.com', sentAt: Date.now() }),
    );

    vi.advanceTimersByTime(10 * 60_000);

    expect(letter.sent()?.codeId).toBe('code-2');
    expect(letter.expired()).toBe(false);
    expect(localStorage.getItem('sensepath.letter')).toContain('code-2');
  });
});
