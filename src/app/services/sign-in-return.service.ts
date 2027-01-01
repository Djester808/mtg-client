import { DestroyRef, Injectable, inject } from '@angular/core';
import { Location } from '@angular/common';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { filter, skip, take } from 'rxjs';
import { storedAuth } from './auth-storage';

/** This tab's own note of whose session ran out: a reload of the sign-in page keeps it. */
const ENDED = 'auth_ended';
/** The path it ran out on. The note holds for that page alone. */
const ENDED_AT = 'auth_ended_at';

/** Pages on the way to a session: passing through one is not moving on. */
const SIGN_IN_PAGES = ['login', 'register', 'recover-account'];

const path = (url: string) => url.split(/[?#]/)[0];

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
  private endedAt: string | null = null;
  /** The session ran out before the app's first page: that page is still to come. */
  private startedEnded = false;

  constructor() {
    // A guest who moves on leaves the ended session behind: whoever signs in next is any reader.
    this.router.events?.subscribe((e) => {
      if (!(e instanceof NavigationEnd)) return;
      const url = e.urlAfterRedirects;
      if (this.startedEnded) {
        this.startedEnded = false;
        // The app's own first page, not a move: where a redirect led, or the page a guard
        // sends the reader back to once signed in.
        this.tie(this.router.parseUrl(url).queryParams['returnUrl'] ?? url);
        return;
      }
      const at = this.noted(ENDED_AT, this.endedAt);
      if (at && path(url) !== at && !SIGN_IN_PAGES.includes(this.firstSegment(url)))
        this.forgetEnded();
    });
  }

  private tie(url: string): void {
    this.endedAt = path(url);
    try {
      sessionStorage.setItem(ENDED_AT, this.endedAt);
    } catch {
      // Kept in memory, as the name is.
    }
  }

  private noted(key: string, kept: string | null): string | null {
    try {
      return kept ?? sessionStorage.getItem(key);
    } catch {
      return kept;
    }
  }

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
    // Before the first page has been reached the router has no address yet: the browser does.
    this.startedEnded = !this.router.navigated;
    // A page on its way counts: the reader asked for it while still signed in.
    const heading = this.router.getCurrentNavigation?.()?.extractedUrl.toString();
    this.tie(this.startedEnded ? this.location.path() : (heading ?? this.router.url));
  }

  /** A sign-out by hand ends the note, and so does the sign-in that reads it. */
  forgetEnded(): string | null {
    const ended = this.noted(ENDED, this.ended);
    this.ended = null;
    this.endedAt = null;
    this.startedEnded = false;
    try {
      sessionStorage.removeItem(ENDED);
      sessionStorage.removeItem(ENDED_AT);
    } catch {
      // Storage that cannot be written holds no note.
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
    const route = this.router.routerState.snapshot.root;
    const url = route.queryParamMap.get('returnUrl');
    // Another account gets neither the last one's words nor its address. A page it chose
    // itself is not that address.
    const at = this.noted(ENDED_AT, this.endedAt);
    const ended = this.forgetEnded();
    const another =
      !!ended && ended !== storedAuth('auth_username') && (!at || path(url ?? '') === at);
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
