import { styledFrame, setPointer } from '../testing/styled-frame';
import { provideLocationMocks } from '@angular/common/testing';
import { Component } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { Router, RouterOutlet, provideRouter } from '@angular/router';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { lastValueFrom } from 'rxjs';
import { authGuard } from '../guards/auth.guard';
import { DeckApiService, DeckSuggestionsRequest } from '../services/deck-api.service';
import { SignInLinkDirective } from '../shared/sign-in-link.directive';
import { selectActiveForumPost, selectForumPosts } from '../store/forum/forum.selectors';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideStore, Store } from '@ngrx/store';
import { EffectsRunner, provideEffects } from '@ngrx/effects';
import { appReducers, appMetaReducers, AuthActions } from '../store';
import { ForumEffects } from '../store/forum/forum.effects';
import { ForumActions } from '../store/forum/forum.actions';
import { selectPostsFailure, selectPostFailure } from '../store/forum/forum.selectors';
import { AuthEffects } from '../store/auth/auth.effects';
import { clearAuth, saveAuth } from '../services/auth-storage';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { HomeComponent } from '../home/home.component';
import { ExploreComponent } from '../explore/explore.component';
import { LoginComponent } from '../auth/login/login.component';
import { makeCard } from '../testing/test-factories';

@Component({ standalone: true, imports: [RouterOutlet], template: '<router-outlet />' })
class SearchHostComponent {}

function checkPromptLayout(host: HTMLElement, mode: string) {
  for (const [width, height, scale] of [
    [375, 667, 1],
    [1280, 800, 1],
    [320, 568, 2],
  ]) {
    let measured = false;
    void styledFrame(width, height).then((frame) => {
      try {
        const { doc } = frame;
        setPointer(frame, width === 1280 ? 'mouse' : 'touch');
        doc.documentElement.style.cssText =
          "--font-body:'DejaVu Sans';--font-display:'DejaVu Sans';--text-scale:" + scale;
        doc.documentElement.toggleAttribute('data-large-text', scale === 2);
        doc.body.style.height = 'calc(100% - var(--nav-top))';
        doc.body.innerHTML = host.innerHTML;
        const action = doc.querySelector<HTMLElement>('app-load-error button')!;
        const rect = action.getBoundingClientRect();
        const label = doc.querySelector<HTMLElement>('app-load-error .empty-title')!;
        const where = mode + ' ' + width;
        expect(label.textContent?.trim()).withContext(where).toBe('Sign in to search');
        expect(rect.height)
          .withContext(where)
          .toBeGreaterThanOrEqual(width === 1280 ? 36 : 44);
        expect(rect.left).withContext(where).toBeGreaterThanOrEqual(0);
        expect(rect.right).withContext(where).toBeLessThanOrEqual(width);
        expect(label.scrollWidth).withContext(where).toBeLessThanOrEqual(label.clientWidth);
        expect(action.scrollWidth).withContext(where).toBeLessThanOrEqual(action.clientWidth);
        measured = true;
      } finally {
        frame.frame.remove();
      }
    });
    tick();
    expect(measured).toBeTrue();
  }
}

@Component({ standalone: true, template: '' })
class PageComponent {}

describe('A search that needs sign-in', () => {
  /** A lazy page whose code arrives when the test says so. */
  let guardedPage: Promise<typeof PageComponent>;
  let showGuardedPage: () => void;

  beforeEach(() => {
    clearAuth();
    // A test that ends a session leaves its note, and the random order decides who reads it.
    sessionStorage.removeItem('auth_ended');
    guardedPage = new Promise((done) => (showGuardedPage = () => done(PageComponent)));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: HomeComponent },
          { path: 'community/explore', component: ExploreComponent },
          { path: 'login', component: LoginComponent },
          { path: 'community', children: [{ path: 'forum', component: LoginComponent }] },
          { path: 'forum/:id', component: LoginComponent },
          { path: 'register', component: LoginComponent },
          { path: 'deck', canActivate: [authGuard], loadComponent: () => guardedPage },
          { path: 'public', loadComponent: () => guardedPage },
        ]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        // Signing in steps back in the history: Karma's own must not move.
        provideLocationMocks(),
        provideStore(appReducers, { metaReducers: appMetaReducers }),
        provideEffects(AuthEffects, ForumEffects),
      ],
    });
    TestBed.inject(Router).setUpLocationChangeListener();
  });
  afterEach(() => {
    // Stop the forum effects' repeat() before TestBed completes the action stream.
    TestBed.inject(EffectsRunner).ngOnDestroy();
    clearAuth();
    sessionStorage.removeItem('auth_ended');
  });

  const failure401 = { status: 401, statusText: 'Unauthorized' };

  /** A signed-in read the server refuses, with a refresh it refuses too. */
  function endSession() {
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(HttpClient)
      .get('/api/preferences')
      .subscribe({ error: () => undefined });
    http.expectOne('/api/preferences').flush(null, failure401);
    http.expectOne('/api/auth/refresh').flush(null, failure401);
    http.expectOne('/api/auth/logout').flush(null);
  }

  /**
   * What the sign-in form dispatches, answered. Never type a password into the form and submit
   * it here: Chrome's password manager takes it for a real sign-in, and at the next history
   * change takes the window's focus for the rest of the run. The browser spec drives the form.
   */
  function submitSignIn(name: string) {
    TestBed.inject(Store).dispatch(AuthActions.login({ username: name, password: '' }));
    TestBed.inject(HttpTestingController)
      .expectOne('/api/auth/login')
      .flush({ username: name, token: 'new' });
  }

  function signInAs(name: string) {
    saveAuth('old', name);
    TestBed.inject(Store).dispatch(AuthActions.restoreSession());
  }

  for (const mode of ['forum', 'post', 'comments']) {
    it(
      'reads again as a guest when the session ends during ' + mode,
      fakeAsync(() => {
        const store = TestBed.inject(Store);
        const http = TestBed.inject(HttpTestingController);
        const router = TestBed.inject(Router);
        const list = mode === 'forum';
        const id = 'e0000000-0000-4000-8000-000000000123';
        const path = list ? '/community/forum' : '/forum/' + id;
        const url = list ? '/api/forum' : '/api/forum/' + id;
        void router.navigateByUrl(path);
        tick();
        signInAs('reader');
        store.dispatch(
          list
            ? ForumActions.loadPosts()
            : mode === 'comments'
              ? ForumActions.loadMoreComments({ id, offset: 50 })
              : ForumActions.loadPost({ id }),
        );
        const first = http.expectOne((r) => r.url === url);
        endSession();
        tick();
        expect(first.cancelled).toBeTrue();
        const again = http.expectOne((r) => r.url === url);
        expect(again.request.headers.has('Authorization')).toBeFalse();
        again.flush(list ? [{ id }] : { id, cards: [], comments: [] });
        expect(router.url).toBe(path);
        if (list) {
          expect(
            store
              .selectSignal(selectForumPosts)()
              .map((p) => p.id),
          ).toEqual([id]);
          expect(store.selectSignal(selectPostsFailure)()).toBeUndefined();
        } else {
          expect(store.selectSignal(selectActiveForumPost)()?.id).toBe(id);
          expect(store.selectSignal(selectPostFailure)()).toBeUndefined();
        }
      }),
    );
  }

  it('forgets whose session ran out at a sign-out by hand', () => {
    signInAs('other');
    sessionStorage.setItem('auth_ended', 'reader');
    TestBed.inject(Store).dispatch(AuthActions.logout());
    TestBed.inject(HttpTestingController).expectOne('/api/auth/logout').flush(null);
    expect(sessionStorage.getItem('auth_ended')).toBeNull();
  });

  /** The page signed in as `me`, with that account's drafts and another's in storage. */
  function draftsOfTwo() {
    const token = (sub: string) => 'x.' + btoa(JSON.stringify({ sub })) + '.x';
    saveAuth(token('me'), 'me');
    TestBed.inject(Store).dispatch(AuthActions.restoreSession());
    const keys = ['me.report.Post.p', 'me.comment.p', 'you.report.Post.p'].map(
      (k) => 'compleat.draft.v1.' + k,
    );
    keys.forEach((k) => localStorage.setItem(k, '{}'));
    return {
      token,
      left: (throughHttp = true) => {
        if (throughHttp)
          TestBed.inject(HttpTestingController).expectOne('/api/auth/logout').flush(null);
        const kept = keys.map((k) => localStorage.getItem(k));
        keys.forEach((k) => localStorage.removeItem(k));
        return kept;
      },
    };
  }

  it("removes the page's report drafts at a sign-out by hand, whatever another tab stored", () => {
    const drafts = draftsOfTwo();
    // A second tab signs somebody else in.
    saveAuth(drafts.token('you'), 'you');
    const sent = spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 204 }));
    TestBed.inject(Store).dispatch(AuthActions.logout());
    // The cookie is theirs: the sign-out goes without it, as the page's account (MtgEngine#1206).
    const init = sent.calls.mostRecent().args[1]!;
    expect(init.credentials).toBe('omit');
    expect(init.headers).toEqual({ Authorization: 'Bearer ' + drafts.token('me') });
    expect(drafts.left(false)).toEqual([null, '{}', '{}']);
  });

  it('keeps the report draft where a session ends by itself', () => {
    const drafts = draftsOfTwo();
    TestBed.inject(Store).dispatch(AuthActions.logout(true, 'me'));
    expect(drafts.left()).toEqual(['{}', '{}', '{}']);
  });

  it('keeps the report draft at a sign-out that follows an expired session', () => {
    const drafts = draftsOfTwo();
    TestBed.inject(Store).dispatch(AuthActions.logout(true, 'me'));
    TestBed.inject(HttpTestingController).expectOne('/api/auth/logout').flush(null);
    // The page shows no account by now, so there is none whose drafts to drop.
    TestBed.inject(Store).dispatch(AuthActions.logout());
    expect(drafts.left()).toEqual(['{}', '{}', '{}']);
  });

  it('forgets the ended session where a session is restored', () => {
    sessionStorage.setItem('auth_ended', 'reader');
    signInAs('other');
    expect(sessionStorage.getItem('auth_ended')).toBeNull();
  });

  it('leaves the page where it is when a later page of Home is refused', fakeAsync(() => {
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(SearchHostComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    const paint = () => {
      tick(50);
      fixture.detectChanges();
      tick(50);
    };
    fixture.detectChanges();
    void TestBed.inject(Router).navigateByUrl('/');
    paint();
    const input = host.querySelector<HTMLInputElement>('.search-input')!;
    input.value = 'Sprite';
    input.dispatchEvent(new Event('input'));
    tick(350);
    const search = () => http.expectOne((r) => r.url === '/api/cards/search');
    search().flush(Array.from({ length: 60 }, (_, i) => makeCard({ name: 'Sprite ' + i })));
    paint();
    const more = host.querySelector<HTMLButtonElement>('.load-more-btn')!;
    more.click();
    const scroll = spyOn(Element.prototype, 'scrollIntoView');
    search().flush(null, failure401);
    paint();
    expect(host.querySelector('app-load-error button')?.textContent?.trim()).toBe('Sign in');
    expect(scroll).not.toHaveBeenCalled();
    fixture.destroy();
    host.remove();
    tick(1200);
  }));

  it('sends a guest to sign in with the address the guard stopped', fakeAsync(() => {
    const router = TestBed.inject(Router);
    void router.navigateByUrl('/deck?sort=name');
    tick();
    expect(router.url).toBe('/login?returnUrl=%2Fdeck%3Fsort%3Dname');
  }));

  for (const open of [true, false]) {
    it(
      'sends an ended session to sign in with the guarded address, ' +
        (open ? 'page open' : 'page still loading'),
      fakeAsync(() => {
        const router = TestBed.inject(Router);
        signInAs('reader');
        void router.navigateByUrl('/deck?sort=name');
        tick();
        if (open) {
          showGuardedPage();
          tick();
        }
        endSession();
        tick();
        showGuardedPage();
        tick();
        expect(router.url).toBe('/login?returnUrl=%2Fdeck%3Fsort%3Dname');
      }),
    );
  }

  it('leaves a public page that is still loading where it was going', fakeAsync(() => {
    const router = TestBed.inject(Router);
    signInAs('reader');
    void router.navigateByUrl('/public');
    tick();
    endSession();
    tick();
    showGuardedPage();
    tick();
    expect(router.url).toBe('/public');
  }));

  it('sends a refused AI stream to sign in with the address', async () => {
    const router = TestBed.inject(Router);
    signInAs('reader');
    const opened = router.navigateByUrl('/deck?sort=name');
    showGuardedPage();
    await opened;
    spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 401 }));
    await lastValueFrom(
      TestBed.inject(DeckApiService).getSuggestionsStream({} as DeckSuggestionsRequest),
    );
    TestBed.inject(HttpTestingController).expectOne('/api/auth/logout').flush(null);
    await new Promise((done) => setTimeout(done));
    expect(router.url).toBe('/login?returnUrl=%2Fdeck%3Fsort%3Dname');
  });

  for (const [who, name] of [
    ['the same account', 'reader'],
    ['another account', 'other'],
  ]) {
    it(
      'gives the words and the address back to ' + who + ' only if it left them',
      fakeAsync(() => {
        const http = TestBed.inject(HttpTestingController);
        const router = TestBed.inject(Router);
        const fixture = TestBed.createComponent(SearchHostComponent);
        const host = fixture.nativeElement as HTMLElement;
        const paint = () => {
          tick();
          fixture.detectChanges();
          tick();
        };
        function type(selector: string, value: string) {
          const input = host.querySelector<HTMLInputElement>(selector)!;
          input.value = value;
          input.dispatchEvent(new Event('input'));
          paint();
        }
        signInAs('reader');
        fixture.detectChanges();
        void router.navigateByUrl('/?sort=name');
        paint();
        type('.search-input', 'Sprite');
        tick(350);
        const search = () => http.expectOne((r) => r.url === '/api/cards/search');
        search().flush(null, failure401);
        http.expectOne('/api/auth/refresh').flush(null, failure401);
        http.expectOne('/api/auth/logout').flush(null);
        search().flush(null, failure401);
        paint();
        host.querySelector<HTMLButtonElement>('app-load-error button')!.click();
        paint();
        submitSignIn(name);
        paint();
        tick(350);
        if (name === 'reader') {
          expect(router.url).toBe('/?sort=name');
          expect(host.querySelector<HTMLInputElement>('.search-input')?.value).toBe('Sprite');
          search().flush([]);
        } else {
          expect(router.url).toBe('/');
          expect(host.querySelector<HTMLInputElement>('.search-input')?.value).toBe('');
          http.expectNone((r) => r.url === '/api/cards/search');
        }
        paint();
        fixture.destroy();
        tick(1200);
      }),
    );
  }

  it('carries the present address from a sign-in link, and stays put on sign-in', fakeAsync(() => {
    @Component({
      standalone: true,
      imports: [SignInLinkDirective],
      template: '<a appSignInLink>Sign in</a>',
    })
    class LinkHostComponent {}
    const router = TestBed.inject(Router);
    void router.navigateByUrl('/public?sort=name');
    showGuardedPage();
    tick();
    const fixture = TestBed.createComponent(LinkHostComponent);
    fixture.detectChanges();
    const link = (fixture.nativeElement as HTMLElement).querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/login');
    link.click();
    tick();
    expect(router.url).toBe('/login?returnUrl=%2Fpublic%3Fsort%3Dname');
    link.click();
    tick();
    expect(router.url).toBe('/login?returnUrl=%2Fpublic%3Fsort%3Dname');
    void router.navigateByUrl('/register');
    tick();
    link.click();
    tick();
    expect(router.url).toBe('/login');
  }));

  it('keeps a page fault and its retry beside the search prompt', fakeAsync(() => {
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(SearchHostComponent);
    const host = fixture.nativeElement as HTMLElement;
    const paint = () => {
      tick();
      fixture.detectChanges();
      tick();
    };
    fixture.detectChanges();
    void TestBed.inject(Router).navigateByUrl('/community/explore');
    paint();
    http.expectOne('/api/explore/commanders').flush(null, { status: 500, statusText: 'Fault' });
    paint();
    const input = host.querySelector<HTMLInputElement>('.explore-search input')!;
    input.value = 'Sprite';
    input.dispatchEvent(new Event('input'));
    tick(200);
    http
      .expectOne((r) => r.url === '/api/explore/search')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    paint();
    expect(
      Array.from(host.querySelectorAll('app-load-error button'), (b) => b.textContent!.trim()),
    ).toEqual(['Sign in', 'Try again']);
    fixture.destroy();
    tick(1200);
  }));

  it('returns to the page, not a search that was never asked for', fakeAsync(() => {
    const http = TestBed.inject(HttpTestingController);
    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(SearchHostComponent);
    const host = fixture.nativeElement as HTMLElement;
    const paint = () => {
      tick();
      fixture.detectChanges();
      tick();
    };
    function type(selector: string, value: string) {
      const input = host.querySelector<HTMLInputElement>(selector)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      paint();
    }
    fixture.detectChanges();
    void router.navigateByUrl('/community/explore');
    paint();
    http
      .expectOne('/api/explore/commanders')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    paint();
    // One letter asks for nothing.
    type('.explore-search input', 'S');
    host.querySelector<HTMLButtonElement>('app-load-error button')!.click();
    paint();
    submitSignIn('reader');
    paint();
    tick(350);
    expect(router.url).toBe('/community/explore');
    http.expectNone((r) => r.url === '/api/explore/search');
    http.expectOne('/api/explore/commanders').flush({ commanders: [] });
    paint();
    expect(host.querySelector<HTMLInputElement>('.explore-search input')?.value).toBe('S');
    fixture.destroy();
    tick(1200);
  }));

  for (const mode of ['home', 'explore', 'suggestions', 'expired', 'outside']) {
    it(
      'returns with the search intact and only to this app: ' + mode,
      fakeAsync(() => {
        const explore = mode === 'explore' || mode === 'suggestions';
        const expired = mode === 'expired';
        const http = TestBed.inject(HttpTestingController);
        const router = TestBed.inject(Router);
        const fixture = TestBed.createComponent(SearchHostComponent);
        const host = fixture.nativeElement as HTMLElement;
        const path = explore ? '/community/explore?sort=name' : '/';
        const field = explore ? '.explore-search input' : '.search-input';
        const url = explore ? '/api/explore/search' : '/api/cards/search';
        const paint = () => {
          tick();
          fixture.detectChanges();
          tick();
        };
        function type(selector: string, value: string) {
          const input = host.querySelector<HTMLInputElement>(selector)!;
          input.value = value;
          input.dispatchEvent(new Event('input'));
          paint();
        }
        function signIn() {
          submitSignIn('reader');
          paint();
        }
        if (expired) {
          saveAuth('old', 'reader');
          TestBed.inject(Store).dispatch(AuthActions.restoreSession());
        }
        fixture.detectChanges();
        if (mode === 'outside') {
          for (const dest of [
            '/community/explore?sort=name',
            '//outside.invalid',
            'https://outside.invalid',
            '/\\outside.invalid',
            '/%2Foutside.invalid',
            '/%252Foutside.invalid',
            'javascript:alert(1)',
            '%2F%2Foutside.invalid',
            '/\t/outside.invalid',
            '/login',
            '/register',
            '/login?returnUrl=%2Fcommunity%2Fexplore',
            '/l%6Fgin;a=1',
          ]) {
            void router.navigate(['/login'], { queryParams: { returnUrl: dest } });
            paint();
            signIn();
            expect(router.url)
              .withContext(dest)
              .toBe(dest === '/community/explore?sort=name' ? dest : '/');
          }
          fixture.destroy();
          tick(500);
          return;
        }
        void router.navigateByUrl(path);
        paint();
        if (explore) {
          http.expectOne('/api/explore/commanders').flush({ commanders: [] });
          host.querySelector<HTMLButtonElement>('.explore-search .asm-btn')!.click();
          paint();
          // The open menu is moved to the body.
          Array.from(document.querySelectorAll<HTMLElement>('.asm-menu [role="option"]'))
            .find((option) => option.textContent!.trim() === 'Cards')!
            .click();
          paint();
        } else {
          host.querySelector<HTMLButtonElement>('[aria-label="Match case"]')!.click();
        }
        type(field, 'Sprite');
        if (mode === 'explore')
          host.querySelector<HTMLButtonElement>('.explore-search button[type="submit"]')!.click();
        tick(350);
        const failure = { status: 401, statusText: 'Unauthorized' };
        const first = http.expectOne((r) => r.url === url);
        expect(first.request.params.get('q')).toBe(
          explore ? 'Sprite' : '(name:"Sprite" or o:"Sprite")',
        );
        expect(first.request.params.get(explore ? 'kind' : 'matchCase')).toBe(
          explore ? 'card' : 'true',
        );
        first.flush(null, failure);
        if (expired) {
          http.expectOne('/api/auth/refresh').flush(null, failure);
          http.expectOne('/api/auth/logout').flush(null);
          // Asked once more as a guest, whom the server refuses too.
          http.expectOne((r) => r.url === url).flush(null, failure);
        }
        paint();
        expect(router.url).toBe(path);
        const button = host.querySelector<HTMLButtonElement>('app-load-error button');
        expect(button?.textContent?.trim()).toBe('Sign in');
        if (!button) throw new Error('Missing sign-in action');
        if (mode === 'home' || mode === 'explore') checkPromptLayout(host, mode);
        button.click();
        paint();
        expect(router.parseUrl(router.url).queryParams['returnUrl']).toBe(path);
        signIn();
        expect(router.url).toBe(path);
        expect(host.querySelector<HTMLInputElement>(field)?.value).toBe('Sprite');
        tick(350);
        const next = http.expectOne((r) => r.url === url);
        expect(next.request.urlWithParams).toBe(first.request.urlWithParams);
        expect(next.request.headers.get('Authorization')).toBe('Bearer new');
        const card = makeCard({ name: 'Spellstutter Sprite' });
        next.flush(explore ? [{ card, name: card.name, kind: 'card', quantity: 1 }] : [card]);
        paint();
        expect(
          host.querySelector(
            explore
              ? '[aria-label="View Spellstutter Sprite"]'
              : '.card-tile[title="Spellstutter Sprite"]',
          ),
        ).not.toBeNull();
        fixture.destroy();
        tick(1200);
      }),
    );
  }
});
