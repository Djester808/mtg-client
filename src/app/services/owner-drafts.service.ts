import { Injectable, inject, signal } from '@angular/core';
import { Store } from '@ngrx/store';
import { ownerOf, storedAuth } from './auth-storage';
interface PageAuth {
  token: string | null;
  username?: string | null;
}
@Injectable({ providedIn: 'root' })
export class OwnerDraftsService {
  readonly saved = signal(true);
  /**
   * The session this page shows. Another tab can sign in someone else and replace the stored
   * token, and what is typed here must not be filed under them (MtgEngine#1090).
   */
  private page?: PageAuth;
  /** What this page last showed: a sign-out clears the store before its effects run. */
  private shown: PageAuth = { token: null, username: null };
  constructor() {
    inject(Store, { optional: true })
      ?.select((state: { auth?: PageAuth } | undefined) => state?.auth)
      .subscribe((auth) => {
        this.page = auth;
        if (auth?.token) this.shown = auth;
      });
  }
  /**
   * The session to act for this page's account with: the stored one, which may be newer,
   * unless another tab signed in somebody else since (MtgEngine#1206). A page that shows
   * nobody, as after its sign-out, has none: what is stored is another tab's.
   */
  session(): PageAuth {
    if (this.page && !this.shown.token) return this.shown;
    const stored = {
      token: storedAuth('auth_token'),
      username: storedAuth('auth_username'),
    };
    const mine = ownerOf(() => this.shown.token);
    const theirs = ownerOf(() => stored.token);
    if (mine && theirs && mine !== theirs) return this.shown;
    return stored.token ? stored : this.shown;
  }
  /**
   * The page's account is leaving: drops its drafts of one kind, where one is named, and
   * remembers it no longer.
   */
  forget(scope?: string): void {
    const owner = this.page ? ownerOf(() => this.shown.token) : this.owner();
    this.shown = { token: null, username: null };
    if (!scope || owner === null) return;
    try {
      const prefix = 'compleat.draft.v1.' + owner + '.' + scope + '.';
      for (const key of Object.keys(localStorage))
        if (key.startsWith(prefix)) localStorage.removeItem(key);
    } catch {
      // A browser that refuses its storage kept no draft in it.
    }
  }
  /** The token of the session this page shows, whatever another tab stored since. */
  token(): string | null {
    // With no session state at all (a test of one part), the stored token is all there is.
    return this.page ? this.page.token : storedAuth('auth_token');
  }
  /** The account this page shows. */
  owner(): string | null {
    return ownerOf(() => this.token());
  }
  /** Where a draft of this page's account is kept; null when nobody is signed in. */
  key(scope: string, id: string): string | null {
    const owner = this.owner();
    return owner === null ? null : 'compleat.draft.v1.' + owner + '.' + scope + '.' + id;
  }
  read<T>(scope: string, id: string, valid: (value: unknown) => value is T): T | null {
    const key = this.key(scope, id);
    if (!key) return null;
    try {
      const raw = localStorage.getItem(key);
      if (!raw || raw.length > 2000000) return null;
      const value: unknown = JSON.parse(raw);
      return valid(value) ? value : null;
    } catch {
      return null;
    }
  }
  write(scope: string, id: string, value: unknown): void {
    const key = this.key(scope, id);
    if (!key) return;
    try {
      const json = JSON.stringify(value);
      if (json.length > 2000000) throw new Error('Draft too large');
      localStorage.setItem(key, json);
      this.saved.set(true);
    } catch {
      this.saved.set(false);
    }
  }
  remove(scope: string, id: string): void {
    const key = this.key(scope, id);
    if (key)
      try {
        localStorage.removeItem(key);
      } catch {
        this.saved.set(false);
      }
  }
}
