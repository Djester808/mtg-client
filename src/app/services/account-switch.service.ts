import { Injectable, InjectionToken, inject } from '@angular/core';
import { forgetKeptFilters } from './kept-filters';
import { ToastService } from './toast.service';

/** The address bar, so that a spec can watch where the page goes. */
export const PAGE_LOCATION = new InjectionToken<Pick<Location, 'pathname' | 'reload' | 'replace'>>(
  'page location',
  { providedIn: 'root', factory: () => window.location },
);

/** This tab's note of the account that took over, read by the page that starts again. */
const SWITCHED = 'auth_switched';

/** A deck or a binder belongs to one account: the new one gets the list instead. */
const OWN_PAGE = /^\/(deck|collection)\/(?!build$)[^/]/;

/**
 * Another tab signed in a second account and this page's session renewed into it
 * (MtgEngine#1208). The page starts again, so what it holds in memory goes: lists, the open
 * card, selections, typed text without a draft, undo, queued writes and answers on their way.
 * What the device keeps under the first account stays, as after any change of account.
 */
@Injectable({ providedIn: 'root' })
export class AccountSwitch {
  private readonly location = inject(PAGE_LOCATION);
  private readonly toast = inject(ToastService);

  /** Call once the new session is in storage, before the page shows any of it. */
  leave(username: string): void {
    forgetKeptFilters();
    try {
      sessionStorage.setItem(SWITCHED, username);
    } catch {
      // A browser that refuses the note still gets the page started again, without the toast.
    }
    const own = OWN_PAGE.exec(this.location.pathname);
    if (own) this.location.replace('/' + own[1]);
    else this.location.reload();
  }

  /** Says why the page started again, once. */
  announce(): void {
    const username = sessionStorage.getItem(SWITCHED);
    if (!username) return;
    sessionStorage.removeItem(SWITCHED);
    this.toast.show(`Signed in as ${username} in another tab.`, 'info', 5000);
  }
}
