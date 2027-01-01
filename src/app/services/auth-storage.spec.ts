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
    expect(remembers('bob')).toBeFalse();
    expect(remembers(null)).toBeFalse();
    localStorage.setItem('auth_token', jwt('bob'));
    expect(remembers('bob')).toBeTrue();
    expect(remembers('ann')).toBeFalse();
  });

  it('keeps this tab’s own choice when it remembers', () => {
    saveAuth(jwt('ann'), 'Ann', true);
    expect(remembers('bob')).toBeTrue();
  });
});
