import { Injectable, inject, signal } from '@angular/core';
import { Store } from '@ngrx/store';
import { ownerOf, storedAuth } from './auth-storage';
@Injectable({ providedIn: 'root' })
export class OwnerDraftsService {
  readonly saved = signal(true);
  /**
   * The session this page shows. Another tab can sign in someone else and replace the stored
   * token, and what is typed here must not be filed under them (MtgEngine#1090).
   */
  private page?: { token: string | null };
  /** The account this page last showed: a sign-out clears the store before its effects run. */
  private shown: string | null = null;
  constructor() {
    inject(Store, { optional: true })
      ?.select((state: { auth?: { token: string | null } } | undefined) => state?.auth)
      .subscribe((auth) => {
        this.page = auth;
        this.shown = ownerOf(() => auth?.token ?? null) ?? this.shown;
      });
  }
  /**
   * The page's account is leaving: drops its drafts of one kind, where one is named, and
   * remembers it no longer.
   */
  forget(scope?: string): void {
    const owner = this.page ? this.shown : this.owner();
    this.shown = null;
    if (!scope || owner === null) return;
    try {
      const prefix = 'compleat.draft.v1.' + owner + '.' + scope + '.';
      for (const key of Object.keys(localStorage))
        if (key.startsWith(prefix)) localStorage.removeItem(key);
    } catch {
      // A browser that refuses its storage kept no draft in it.
    }
  }
  /** The account this page shows, whatever another tab stored since. */
  owner(): string | null {
    // With no session state at all (a test of one part), the stored token is all there is.
    return ownerOf(() => (this.page ? this.page.token : storedAuth('auth_token')));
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
