const COOKIE_ACCOUNT = 'auth_cookie_account';

/** Shared by HTTP, streaming, live play and session restoration. */
export function storedAuth(key: 'auth_token' | 'auth_username'): string | null {
  return sessionStorage.getItem(key) ?? localStorage.getItem(key);
}
/**
 * The account id the token names, for keys that are per account; null for no token, or
 * blocked or unreadable storage.
 */
export function ownerOf(read: () => string | null): string | null {
  try {
    const token = read();
    if (!token) return null;
    const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    const owner =
      claims.sub ??
      claims.nameid ??
      claims['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'];
    return typeof owner === 'string' && owner.length <= 100 ? owner : null;
  } catch {
    return null;
  }
}
export function rememberSession(): boolean {
  return sessionStorage.getItem('auth_session_only') !== 'true';
}
export function saveAuth(token: string, username: string, remember = rememberSession()): void {
  clearAuth();
  const storage = remember ? localStorage : sessionStorage;
  storage.setItem('auth_token', token);
  storage.setItem('auth_username', username);
  if (!remember) sessionStorage.setItem('auth_session_only', 'true');
  // A sign-in or a renewal just set the refresh cookie, which every tab shares.
  const account = ownerOf(() => token);
  if (account) localStorage.setItem(COOKIE_ACCOUNT, account);
  else forgetCookieAccount();
}
/** The account the shared refresh cookie was last set for; null when no tab has said. */
export function cookieAccount(): string | null {
  return localStorage.getItem(COOKIE_ACCOUNT);
}
export function forgetCookieAccount(): void {
  localStorage.removeItem(COOKIE_ACCOUNT);
}
/** Whether this account's sign-in is kept past the tab: another tab may have chosen that. */
export function remembers(account: string | null): boolean {
  const kept = ownerOf(() => localStorage.getItem('auth_token'));
  return (account !== null && kept === account) || rememberSession();
}
/** Removes the sign-in; given an account, another account's sign-in stays. */
export function clearAuth(account: string | null = null): void {
  if (account === null) forgetCookieAccount();
  for (const storage of [localStorage, sessionStorage]) {
    const owner = ownerOf(() => storage.getItem('auth_token'));
    if (account !== null && owner !== null && owner !== account) continue;
    storage.removeItem('auth_token');
    storage.removeItem('auth_username');
    storage.removeItem('auth_session_only');
  }
}
