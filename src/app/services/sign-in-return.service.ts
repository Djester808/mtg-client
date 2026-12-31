import { DestroyRef, Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { storedAuth } from './auth-storage';

/** Only in this navigation, never history, storage, or the login URL. */
class SearchTrip {
  readonly searches = new Map<object, unknown>();
  constructor(readonly url: string) {}
}

@Injectable({ providedIn: 'root' })
export class SignInReturn {
  private readonly router = inject(Router);
  private readonly readers = new Map<object, () => unknown>();
  /** Whose session ran out, until somebody signs in. A guest leaves this empty. */
  private ended: string | null = null;

  /** Call while the ended session is still in storage. */
  sessionEnded(): void {
    this.ended = storedAuth('auth_username') ?? this.ended;
  }

  /** Sample just the live search controls at the press, never rows or account data.
   * A nested picker and its parent each get their own state, once. */
  keep<T>(component: object, read: () => T): T | undefined {
    const key = component.constructor;
    this.readers.set(key, read);
    inject(DestroyRef).onDestroy(() => this.readers.delete(key));
    const nav = this.router.getCurrentNavigation?.() ?? this.router.lastSuccessfulNavigation;
    const trip = nav?.extras.info;
    if (!(trip instanceof SearchTrip)) return;
    const saved = trip.searches.get(key) as T | undefined;
    trip.searches.delete(key);
    return saved;
  }

  signIn(): void {
    const returnUrl = this.router.url;
    const page = this.firstSegment(returnUrl);
    // Already there: keep the address that brought the reader.
    if (page === 'login') return;
    if (page === 'register') {
      void this.router.navigate(['/login']);
      return;
    }
    const info = new SearchTrip(returnUrl);
    for (const [key, read] of this.readers) info.searches.set(key, read());
    void this.router.navigate(['/login'], { queryParams: { returnUrl }, info });
  }

  /** Call once the new session is in storage. */
  finish(): void {
    // Another account gets neither the last one's words nor its address.
    const another = !!this.ended && this.ended !== storedAuth('auth_username');
    this.ended = null;
    const route = this.router.routerState.snapshot.root;
    const url = route.queryParamMap.get('returnUrl');
    // Accept only a single rooted app path. Angular handles the query and fragment.
    if (
      another ||
      route.firstChild?.routeConfig?.path !== 'login' ||
      !url ||
      !/^\/(?:[a-z0-9?#]|$)/i.test(url) ||
      /[\\\s]/.test(url) ||
      ['login', 'register'].includes(this.firstSegment(url))
    ) {
      void this.router.navigate(['/']);
      return;
    }
    const trip = this.router.lastSuccessfulNavigation?.extras.info;
    const info = trip instanceof SearchTrip && trip.url === url ? trip : undefined;
    void this.router.navigateByUrl(url, { replaceUrl: true, info });
  }

  /** The first path segment as the router reads it, so an encoded spelling counts too. */
  private firstSegment(url: string): string {
    return this.router.parseUrl(url).root.children['primary']?.segments[0]?.path ?? '';
  }
}
