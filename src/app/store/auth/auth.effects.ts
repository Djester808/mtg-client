import {
  saveAuth,
  clearAuth,
  cookieAccount,
  forgetCookieAccount,
  ownerOf,
  storedAuth,
} from '../../services/auth-storage';
import { forgetKeptFilters } from '../../services/kept-filters';
import { OwnerDraftsService } from '../../services/owner-drafts.service';
import { SignInReturn } from '../../services/sign-in-return.service';
import { Injectable } from '@angular/core';
import {
  NavigationCancel,
  NavigationCancellationCode,
  NavigationEnd,
  NavigationError,
  Router,
} from '@angular/router';
import { Actions, createEffect, ofType, ROOT_EFFECTS_INIT } from '@ngrx/effects';
import { catchError, filter, map, of, switchMap, take, tap, takeUntil } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { OfflineReadCache } from '../../services/offline-read-cache.service';
import { AuthActions } from './auth.actions';
import { describeHttpError } from '../../utils/http-error.utils';

@Injectable()
export class AuthEffects {
  login$ = createEffect(() =>
    this.actions$.pipe(
      ofType(AuthActions.login),
      switchMap(({ username, password, rememberMe }) =>
        this.authService.login(username, password, rememberMe).pipe(
          takeUntil(this.actions$.pipe(ofType(AuthActions.logout, AuthActions.register))),
          // The username comes from the RESPONSE, never from what was typed. Login accepts
          // either a username or an email address, so echoing the request put people's
          // email addresses in the navbar, in the avatar's colour hash, and into every
          // /u/:username link built from the store — where it 404s, because no profile is
          // keyed on an email.
          map((res) =>
            AuthActions.loginSuccess({
              token: res.token,
              username: res.username,
              ...(rememberMe === undefined ? {} : { rememberMe }),
            }),
          ),
          catchError((err) =>
            of(AuthActions.loginFailure({ error: describeHttpError(err, 'Login failed') })),
          ),
        ),
      ),
    ),
  );

  register$ = createEffect(() =>
    this.actions$.pipe(
      ofType(AuthActions.register),
      switchMap(({ username, email, password, acceptedTerms }) =>
        this.authService.register(username, email, password, acceptedTerms).pipe(
          takeUntil(this.actions$.pipe(ofType(AuthActions.logout, AuthActions.login))),
          // Same rule as login: the server's spelling of the username wins.
          map((res) => AuthActions.registerSuccess({ token: res.token, username: res.username })),
          catchError((err) =>
            of(
              AuthActions.registerFailure({ error: describeHttpError(err, 'Registration failed') }),
            ),
          ),
        ),
      ),
    ),
  );

  persistOnSuccess$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(AuthActions.loginSuccess, AuthActions.registerSuccess),
        tap((action) => {
          // A change of account starts without the last one's filters (#1081).
          forgetKeptFilters();
          const { token, username } = action;
          saveAuth(token, username, !('rememberMe' in action) || action.rememberMe !== false);
          this.signInReturn.finish();
        }),
      ),
    { dispatch: false },
  );

  clearOnLogout$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(AuthActions.logout),
        tap(({ expired, account }) => {
          // Storage and the refresh cookie are every tab's: end this page's session only.
          const { token } = this.drafts.session();
          const mine = ownerOf(() => token);
          const holder = cookieAccount() ?? ownerOf(() => storedAuth('auth_token'));
          const ownCookie = !mine || !holder || holder === mine;
          if (expired) this.signInReturn.sessionEnded(account);
          else this.signInReturn.forgetEnded();
          // A report is private, and the computer may be shared. A session that ends by itself
          // keeps it, for the sign-in that follows.
          this.drafts.forget(expired ? undefined : 'report');
          // A page that shows nobody has no session: what a tab left since is not its to end.
          if (token || (cookieAccount() ?? storedAuth('auth_token')) === null) {
            this.authService.logout(token, ownCookie).subscribe({ error: () => undefined });
            clearAuth(mine);
            if (ownCookie) forgetCookieAccount();
          }
          forgetKeptFilters();
          // The saved offline copy of this user's lists goes with the session (#152).
          void this.offlineReads.clear();
          // A public page stays. Guarded pages must still leave private data
          // behind, as must an explicit sign-out.
          if (!expired) void this.router.navigate(['/login']);
          else this.leaveGuardedPage();
        }),
      ),
    { dispatch: false },
  );

  /** A restored session is not the one that ran out: its note goes. */
  forgetEndedOnRestore$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(AuthActions.restoreSession),
        filter(() => storedAuth('auth_token') !== null),
        tap(() => this.signInReturn.forgetEnded()),
      ),
    { dispatch: false },
  );

  /**
   * A start with no session to restore clears the offline copy (#152). "Don't remember me"
   * keeps the session in sessionStorage, which the browser drops on close, so this is what
   * removes that user's lists from a shared computer; sign-out alone never runs for them.
   */
  clearWithoutSession$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(ROOT_EFFECTS_INIT),
        filter(() => storedAuth('auth_token') === null),
        tap(() => void this.offlineReads.clear()),
      ),
    // mutation-gate equivalent `{}`: the effect's stream is the same; only EffectsModule reads it
    // mutation-gate equivalent `true`: mocked actions cannot show the re-dispatched init action
    { dispatch: false },
  );

  /**
   * A page still on its way here has passed its guard already, so the one that
   * counts is where the navigation ends, not the one on screen.
   */
  private leaveGuardedPage(): void {
    const leave = () => {
      const route = this.router.routerState.snapshot.root.firstChild;
      if (route?.routeConfig?.canActivate?.length) this.signInReturn.signIn();
    };
    if (!this.router.getCurrentNavigation()) return leave();
    const replaced = [
      NavigationCancellationCode.Redirect,
      NavigationCancellationCode.SupersededByNewNavigation,
    ];
    this.router.events
      .pipe(
        filter(
          (event) =>
            event instanceof NavigationEnd ||
            event instanceof NavigationError ||
            (event instanceof NavigationCancel && !replaced.includes(event.code!)),
        ),
        take(1),
      )
      .subscribe(leave);
  }

  constructor(
    private actions$: Actions,
    private authService: AuthService,
    private router: Router,
    private signInReturn: SignInReturn,
    private offlineReads: OfflineReadCache,
    // Made with the effects, so that it has seen the session before a sign-out clears it.
    private drafts: OwnerDraftsService,
  ) {}
}
