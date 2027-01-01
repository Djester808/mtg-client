import { DestroyRef, Injectable, inject } from '@angular/core';
import { Location } from '@angular/common';
import { NavigationStart, Router } from '@angular/router';
import { filter, skip, take } from 'rxjs';
import { storedAuth } from './auth-storage';

/** This tab's own note of whose session ran out: a reload of the sign-in page keeps it. */
const ENDED = 'auth_ended';

/** Only in this navigation, never history, storage, or the login URL. */
class SearchTrip {
  readonly searches = new Map<object, unknown>();
  constructor(readonly url: string) {}
}

@Injectable({ providedIn: 'root' })
export class SignInReturn {
  private readonly router = inject(Router);
  private readonly readers = new Map<object, () => unknown>();
  private readonly location = inject(Location);
  /** The words going back with the reader; a step back in history carries no navigation state. */
  private returning?: SearchTrip;
  /** The note of the ended account, also where storage refused it. */
  private ended: string | null = null;

  /**
   * Notes whose session ran out, until somebody signs in. `account` is the name the refused
   * request was signed with: storage is shared with other tabs, and may name another by now.
   */
  sessionEnded(account: string | null | undefined = storedAuth('auth_username')): void {
    if (!account) return;
    this.ended = account;
    // A full or refused storage must not stop the sign-out that follows.
    try {
      sessionStorage.setItem(ENDED, account);
    } catch {
      // Kept in memory: only a reload of the sign-in page forgets it.
    }
  }

  /** A sign-out by hand ends the note, and so does the sign-in that reads it. */
  forgetEnded(): string | null {
    let ended = this.ended;
    this.ended = null;
    try {
      ended ??= sessionStorage.getItem(ENDED);
      sessionStorage.removeItem(ENDED);
    } catch {
      // Storage that cannot be read holds no note.
    }
    return ended;
  }

  /** Sample just the live search controls at the press, never rows or account data.
   * A nested picker and its parent each get their own state, once. */
  keep<T>(component: object, read: () => T): T | undefined {
    const key = component.constructor;
    this.readers.set(key, read);
    inject(DestroyRef).onDestroy(() => this.readers.delete(key));
    const nav = this.router.getCurrentNavigation?.() ?? this.router.lastSuccessfulNavigation;
    const info = nav?.extras.info;
    const trip = info instanceof SearchTrip ? info : this.returning;
    if (!trip) return;
    const saved = trip.searches.get(key) as T | undefined;
    trip.searches.delete(key);
    return saved;
  }

  signIn(): void {
    const returnUrl = this.router.url;
    const page = this.firstSegment(returnUrl);
    // Already there: keep the address that brought the reader.
    if (page === 'login') return;
    // Neither of these is a page to come back to: signing in from them leads Home.
    if (page === 'register' || page === 'recover-account') {
      void this.router.navigate(['/login']);
      return;
    }
    const info = new SearchTrip(returnUrl);
    for (const [key, read] of this.readers) info.searches.set(key, read());
    // `from` says the page is the entry behind the sign-in page, also after its reload.
    const extras = { queryParams: { returnUrl }, info, state: { from: returnUrl } };
    void this.router.navigate(['/login'], extras);
  }

  /** Call once the new session is in storage. */
  finish(): void {
    // Another account gets neither the last one's words nor its address.
    const ended = this.forgetEnded();
    const another = !!ended && ended !== storedAuth('auth_username');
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
    // The page is already behind this one: go back to it, so that it does not stand in the
    // history twice and one press of Back leaves it.
    if ((this.location.getState() as { from?: unknown } | null)?.from === url) {
      this.returning = info;
      // Held until the reader goes on from there: a page inside another is built only after
      // the step back has ended. The first start is the step back itself.
      this.router.events
        .pipe(
          filter((event) => event instanceof NavigationStart),
          skip(1),
          take(1),
        )
        .subscribe(() => (this.returning = undefined));
      this.location.back();
      return;
    }
    void this.router.navigateByUrl(url, { replaceUrl: true, info });
  }

  /** The first path segment as the router reads it, so an encoded spelling counts too. */
  private firstSegment(url: string): string {
    return this.router.parseUrl(url).root.children['primary']?.segments[0]?.path ?? '';
  }
}
