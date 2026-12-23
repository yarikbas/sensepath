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
});
