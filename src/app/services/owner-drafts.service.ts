import { Injectable, signal } from '@angular/core';
import { storedOwner } from './auth-storage';
@Injectable({ providedIn: 'root' })
export class OwnerDraftsService {
  readonly saved = signal(true);
  private key(scope: string, id: string): string | null {
    const owner = storedOwner();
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
