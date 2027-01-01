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
/**
 * The account and the server sign-in a token belongs to: a renewal keeps both, a new sign-in
 * does not. A token that names no sign-in stands only for itself.
 */
function sessionOf(token: string | null): string | null {
  const account = ownerOf(() => token);
  if (account === null) return token;
  const { session } = JSON.parse(atob(token!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  return typeof session === 'string' ? account + ' ' + session : token;
}
/**
 * The one answer to "may what was asked then sign this page out now": only while the page
 * still shows the account and the sign-in that asked (MtgEngine#1206).
 */
export function sameSession(shown: string | null, asked: string | null): boolean {
  return sessionOf(shown) === sessionOf(asked);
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
  noteCookie(token);
}
/** A sign-in or a renewal just set the refresh cookie, which every tab shares: whose it is. */
export function noteCookie(token: string): void {
  const account = ownerOf(() => token);
  if (!account) return forgetCookieAccount();
  try {
    localStorage.setItem(COOKIE_ACCOUNT, account);
  } catch {
    // A full storage: no note is better than another account's.
    forgetCookieAccount();
  }
}
/** The account the shared refresh cookie was last set for; null when no tab has said. */
export function cookieAccount(): string | null {
  return localStorage.getItem(COOKIE_ACCOUNT);
}
export function forgetCookieAccount(): void {
  localStorage.removeItem(COOKIE_ACCOUNT);
}
/**
 * Whether a renewal for this account is kept past the tab. This tab's own choice holds for the
 * page's account, and where either is unknown. Another account is kept only when a tab already
 * keeps it there.
 */
export function remembers(account: string | null, own: string | null): boolean {
  if (account !== null && ownerOf(() => localStorage.getItem('auth_token')) === account)
    return true;
  return (account === null || own === null || account === own) && rememberSession();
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
