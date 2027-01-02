import { LocalTokenStorage } from './token-storage';

const KEY = 'sensepath.refreshToken';
const ACCOUNT_KEY = 'sensepath.refreshOwner';

describe('LocalTokenStorage', () => {
  let storage: LocalTokenStorage;

  beforeEach(() => {
    localStorage.clear();
    storage = new LocalTokenStorage();
  });

  it('keeps the refresh token as a plain string an older tab can still read', () => {
    storage.setRefreshToken('refresh-123', 'account-a');

    // An older version of the app reads this key as a bare token; it must not find JSON here,
    // or its next refresh would send the wrong value, get a 401 and clear a newer tab's session.
    expect(localStorage.getItem(KEY)).toBe('refresh-123');
    expect(storage.getRefreshToken()).toBe('refresh-123');
    expect(storage.getAccountId()).toBe('account-a');
  });

  it('treats the owner as unknown when the stored token no longer matches it', () => {
    storage.setRefreshToken('token-a', 'account-a');
    // An older tab (or another version) rewrites only the bare token key, leaving the owner record stale.
    localStorage.setItem(KEY, 'token-b');

    expect(storage.getRefreshToken()).toBe('token-b');
    // The owner record still describes token-a, so it must not be trusted for token-b.
    expect(storage.getAccountId()).toBeNull();
  });

  it('reads a bare token written by an older version, with no account', () => {
    localStorage.setItem(KEY, 'legacy-token');

    expect(storage.getRefreshToken()).toBe('legacy-token');
    expect(storage.getAccountId()).toBeNull();
  });

  it('drops the account when a token is stored without one', () => {
    storage.setRefreshToken('t1', 'account-a');
    storage.setRefreshToken('t2');

    expect(storage.getRefreshToken()).toBe('t2');
    expect(storage.getAccountId()).toBeNull();
    expect(localStorage.getItem(ACCOUNT_KEY)).toBeNull();
  });

  it('clears both the token and the account', () => {
    storage.setRefreshToken('t1', 'account-a');
    storage.clear();

    expect(storage.getRefreshToken()).toBeNull();
    expect(storage.getAccountId()).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(localStorage.getItem(ACCOUNT_KEY)).toBeNull();
  });
});

describe('LocalTokenStorage in two tabs', () => {
  it('hears that another tab has signed out, and nothing else', () => {
    const heard = vi.fn();
    const stop = new LocalTokenStorage().onCleared(heard);
    const change = (key: string | null, newValue: string | null) =>
      window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
    change('sensepath.refreshToken', 'next');
    change('sensepath.letter', null);
    expect(heard).not.toHaveBeenCalled();
    change('sensepath.refreshToken', null);
    change(null, null);
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    change('sensepath.refreshToken', null);
    expect(heard).toHaveBeenCalledTimes(2);
  });
});
