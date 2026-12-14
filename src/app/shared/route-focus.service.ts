import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, Injectable, NgZone, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

/**
 * Tells keyboard and screen-reader users that a navigation happened, which a single-page app
 * otherwise never does: the URL and the content change, but focus stays on the link that was
 * pressed and nothing is announced.
 *
 * After a navigation that changes the path, focus moves to the new page's `h1` — the heading
 * names the page when it is read out, and the next Tab continues into the page. Pages that
 * render their heading only when their data arrives, or swap a "Loading…" heading for the
 * real one, are followed for {@link settleMs}. A page with no heading gets focus on `main`
 * and its title is announced through {@link announcement} instead.
 *
 * Left alone: the first page load (Tab must still start at the skip link), a change of query
 * or fragment only (filters and sorts rewrite the query as you type), and anything the person
 * focuses themselves while the page settles.
 */
@Injectable({ providedIn: 'root' })
export class RouteFocusService {
  /** Read by the shell's polite live region. */
  readonly announcement = signal('');
  /** How long a page's heading is waited for and followed after a navigation. */
  settleMs = 5000;

  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);
  private readonly zone = inject(NgZone);
  private lastPath: string | null = null;
  private stopSettling: (() => void) | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopSettling?.());
  }

  /** Starts moving focus into `main` after each navigation. Called once, by the shell. */
  watch(main: HTMLElement): void {
    this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe((event) => {
        const path = event.urlAfterRedirects.split(/[?#]/)[0];
        const previous = this.lastPath;
        this.lastPath = path;
        if (previous !== null && previous !== path) this.settle(main);
      });
  }

  private settle(main: HTMLElement): void {
    this.stopSettling?.();
    this.announcement.set('');
    let target: HTMLElement | null = null;

    const focusHeading = (): boolean => {
      const heading = main.querySelector('h1');
      if (!heading) return false;
      if (heading === target && heading.isConnected) return true;
      if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
      target = heading;
      heading.focus();
      return true;
    };
    // A focus that is not ours means the person (or the page itself) chose where to be.
    const onFocusIn = (event: FocusEvent) => {
      if (event.target !== target && event.target !== main) stop();
    };
    const observer = new MutationObserver(() => {
      const active = this.doc.activeElement;
      // Only re-take focus that was ours: still on main, or dropped to <body> because the
      // heading we focused was removed.
      if (active === main || active === this.doc.body || active === null) focusHeading();
    });
    // Outside Angular: a pending timer in the zone would hold the app "unstable" for its length.
    const timer = this.zone.runOutsideAngular(() => setTimeout(() => stop(), this.settleMs));
    const stop = () => {
      clearTimeout(timer);
      observer.disconnect();
      this.doc.removeEventListener('focusin', onFocusIn, true);
      if (this.stopSettling === stop) this.stopSettling = null;
    };
    this.stopSettling = stop;

    // The routed page renders on the next change detection, after NavigationEnd.
    setTimeout(() => {
      if (this.stopSettling !== stop) return;
      if (!focusHeading()) {
        target = main;
        main.focus();
        this.announcement.set(this.doc.title);
      }
      this.zone.runOutsideAngular(() => {
        this.doc.addEventListener('focusin', onFocusIn, true);
        observer.observe(main, { childList: true, subtree: true });
      });
    });
  }
}
