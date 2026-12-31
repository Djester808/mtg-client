import { styledFrame, setPointer } from '../testing/styled-frame';
import { Component } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { Router, RouterOutlet, provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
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

describe('A search that needs sign-in', () => {
  beforeEach(() => {
    clearAuth();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: HomeComponent },
          { path: 'community/explore', component: ExploreComponent },
          { path: 'login', component: LoginComponent },
          { path: 'community', children: [{ path: 'forum', component: LoginComponent }] },
          { path: 'forum/:id', component: LoginComponent },
        ]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideStore(appReducers, { metaReducers: appMetaReducers }),
        provideEffects(AuthEffects, ForumEffects),
      ],
    });
  });
  afterEach(() => {
    // Stop the forum effects' repeat() before TestBed completes the action stream.
    TestBed.inject(EffectsRunner).ngOnDestroy();
    clearAuth();
  });

  for (const mode of ['forum', 'post', 'comments']) {
    it(
      'shows sign-in when the session ends during ' + mode,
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
        saveAuth('old', 'reader');
        store.dispatch(AuthActions.restoreSession());
        store.dispatch(
          list
            ? ForumActions.loadPosts()
            : mode === 'comments'
              ? ForumActions.loadMoreComments({ id, offset: 50 })
              : ForumActions.loadPost({ id }),
        );
        const failure = { status: 401, statusText: 'Unauthorized' };
        http.expectOne((r) => r.url === url).flush(null, failure);
        http.expectOne('/api/auth/refresh').flush(null, failure);
        http.expectOne('/api/auth/logout').flush(null);
        tick();
        expect(router.url).toBe(path);
        const state = list
          ? store.selectSignal(selectPostsFailure)()
          : store.selectSignal(selectPostFailure)();
        expect(state?.message).toBe('Sign in to see this');
      }),
    );
  }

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
    type('#username', 'reader');
    type('#password', 'password');
    host.querySelector<HTMLButtonElement>('app-login button[type=submit]')!.click();
    http.expectOne('/api/auth/login').flush({ username: 'reader', token: 'new' });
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
          type('#username', 'reader');
          type('#password', 'password');
          host.querySelector<HTMLButtonElement>('app-login button[type=submit]')!.click();
          http.expectOne('/api/auth/login').flush({ username: 'reader', token: 'new' });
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
          const select = host.querySelector<HTMLSelectElement>('.explore-search select')!;
          select.value = 'card';
          select.dispatchEvent(new Event('change'));
        } else {
          host.querySelector<HTMLButtonElement>('[aria-label="Match case"]')!.click();
        }
        type(field, 'Sprite');
        if (mode === 'explore')
          host.querySelector<HTMLButtonElement>('.explore-search button')!.click();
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
