/** Shared by HTTP, streaming, live play and session restoration. */
export function storedAuth(key: 'auth_token' | 'auth_username'): string | null {
  return sessionStorage.getItem(key) ?? localStorage.getItem(key);
}
/** The signed-in account's id as its token names it, for keys that are per account. */
export function storedOwner(): string | null {
  return ownerOf(() => storedAuth('auth_token'));
}
/** The account id the token names; null for no token, or blocked or unreadable storage. */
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
}
export function clearAuth(): void {
  for (const storage of [localStorage, sessionStorage]) {
    storage.removeItem('auth_token');
    storage.removeItem('auth_username');
    storage.removeItem('auth_session_only');
  }
}
