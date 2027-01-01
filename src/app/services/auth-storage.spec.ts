import { clearAuth, cookieAccount, remembers, saveAuth, storedAuth } from './auth-storage';

const jwt = (sub: string) => 'x.' + btoa(JSON.stringify({ sub })) + '.x';

describe('auth storage with two tabs', () => {
  const reset = () => {
    localStorage.clear();
    sessionStorage.clear();
  };
  beforeEach(reset);
  afterEach(reset);

  it('notes whose refresh cookie a sign-in or renewal just set', () => {
    saveAuth(jwt('ann'), 'Ann');
    expect(cookieAccount()).toBe('ann');
    saveAuth(jwt('bob'), 'Bob', false);
    expect(cookieAccount()).toBe('bob');
    // A token that names nobody leaves no claim about the cookie.
    saveAuth('opaque', 'Who');
    expect(cookieAccount()).toBeNull();
  });

  it('removes one account’s sign-in and leaves the other one’s', () => {
    saveAuth(jwt('ann'), 'Ann', false);
    localStorage.setItem('auth_token', jwt('bob'));
    localStorage.setItem('auth_username', 'Bob');
    clearAuth('ann');
    expect(sessionStorage.getItem('auth_token')).toBeNull();
    expect(sessionStorage.getItem('auth_session_only')).toBeNull();
    expect(localStorage.getItem('auth_username')).toBe('Bob');
  });

  it('removes a sign-in that names nobody, and everything when no account is given', () => {
    saveAuth('opaque', 'Who');
    clearAuth('ann');
    expect(storedAuth('auth_token')).toBeNull();
    saveAuth(jwt('bob'), 'Bob');
    clearAuth();
    expect(storedAuth('auth_token')).toBeNull();
    expect(cookieAccount()).toBeNull();
  });

  it('keeps an account past the tab when another tab chose that for it', () => {
    saveAuth(jwt('ann'), 'Ann', false);
    expect(remembers('bob', 'ann')).toBeFalse();
    expect(remembers(null, 'ann')).toBeFalse();
    localStorage.setItem('auth_token', jwt('bob'));
    expect(remembers('bob', 'ann')).toBeTrue();
    expect(remembers('ann', 'ann')).toBeFalse();
  });

  it('lends this tab’s own choice to its own account only, or to an unknown one', () => {
    saveAuth(jwt('ann'), 'Ann', true);
    localStorage.removeItem('auth_token');
    expect(remembers('bob', 'ann')).toBeFalse();
    expect(remembers('ann', 'ann')).toBeTrue();
    expect(remembers(null, 'ann')).toBeTrue();
    expect(remembers('bob', null)).toBeTrue();
  });

  /** A browser that is full, or refuses, for one key. */
  const refuse = (refused: string) => {
    const write = Storage.prototype.setItem;
    spyOn(Storage.prototype, 'setItem').and.callFake(function (this: Storage, key, value) {
      if (key === refused) throw new DOMException('full', 'QuotaExceededError');
      write.call(this, key, value);
    });
  };

  it('signs in for the tab although the cookie note cannot be written, and keeps no old note', () => {
    saveAuth(jwt('ann'), 'Ann');
    refuse('auth_cookie_account');
    expect(() => saveAuth(jwt('bob'), 'Bob', false)).not.toThrow();
    expect(sessionStorage.getItem('auth_token')).toBe(jwt('bob'));
    expect(cookieAccount()).toBeNull();
  });
});
