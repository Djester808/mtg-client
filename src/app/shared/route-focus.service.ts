import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, Injectable, NgZone, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

/** Navigation and a successful retry both introduce the loaded content by its heading. */
export function focusHeading(heading: HTMLElement, options?: FocusOptions): void {
  if (heading.tabIndex < 0 && !heading.hasAttribute('tabindex'))
    heading.setAttribute('tabindex', '-1');
  heading.focus(options);
}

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
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.destroyRef.onDestroy(() => this.stopSettling?.());
  }

  /** Starts moving focus into `main` after each navigation. Called once, by the shell. */
  watch(main: HTMLElement): void {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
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
    // `main` is the scroll container, not the document, so the router's own scroll handling
    // never reaches it: a new page opened at the old page's offset, past anything at its top.
    main.scrollTop = 0;
    let target: HTMLElement | null = null;

    const focusPage = (): boolean => {
      const heading = main.querySelector('h1');
      if (!heading) return false;
      // Already ours: the person moved off it (to <body>, by clicking the page) on purpose.
      if (heading === target) return true;
      target = heading;
      focusHeading(heading);
      return true;
    };
    // Re-take focus only while it is still where we left it — on main, or dropped to <body>
    // because the heading we focused was removed. Anything else the person (or the page
    // itself) chose, and stays.
    const observer = new MutationObserver(() => {
      const active = this.doc.activeElement;
      if (active === main || active === this.doc.body) focusPage();
    });
    // The routed page renders on the next change detection, after NavigationEnd.
    const start = setTimeout(() => {
      if (!focusPage()) {
        target = main;
        main.focus();
        this.announcement.set(this.doc.title);
      }
      // Outside Angular: a pending timer in the zone would hold the app "unstable" for its
      // length, and the observer needs no change detection.
      this.zone.runOutsideAngular(() => {
        observer.observe(main, { childList: true, subtree: true });
        setTimeout(stop, this.settleMs);
      });
    });
    // A newer navigation, or the app going away, cancels everything this one scheduled: a
    // start that had not run yet would otherwise focus and observe for a page that is gone.
    const stop = () => {
      clearTimeout(start);
      observer.disconnect();
    };
    this.stopSettling = stop;
  }
}
