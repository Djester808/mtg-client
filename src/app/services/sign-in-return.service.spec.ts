import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { Component } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { SignInReturn } from './sign-in-return.service';

@Component({ standalone: true, template: '' })
class PageComponent {}

describe('SignInReturn', () => {
  let service: SignInReturn;
  let router: Router;

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'login', component: PageComponent },
          { path: 'forum', redirectTo: '/community/forum', pathMatch: 'full' },
          { path: '**', component: PageComponent },
        ]),
        provideLocationMocks(),
      ],
    });
    service = TestBed.inject(SignInReturn);
    router = TestBed.inject(Router);
  });
  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  /** Where `finish` sends a reader who signed in at `address`. */
  function landing(address: string): string {
    void router.navigateByUrl(address);
    tick();
    service.finish();
    tick();
    return router.url;
  }

  const signedInAs = (name: string) => localStorage.setItem('auth_username', name);

  /** `reader`'s session ends on the page at /kb. */
  function endedOnKb(reader?: string) {
    void router.navigateByUrl('/kb');
    tick();
    service.sessionEnded(reader);
  }

  it('goes to the rooted address it was given', fakeAsync(() => {
    expect(landing('/login?returnUrl=%2Fkb%3Fq%3Dward')).toBe('/kb?q=ward');
  }));

  for (const [name, returnUrl] of [
    ['none', null],
    ['another host', '//outside.invalid'],
    ['a scheme', 'https://outside.invalid'],
    ['a relative path', 'kb'],
    ['a backslash', '/\\outside.invalid'],
    ['a space', '/kb outside'],
    ['sign-in', '/login'],
    ['registration', '/register'],
    ['an encoded sign-in', '/%6Cogin'],
  ] as const) {
    it(
      'goes Home for a return address that is ' + name,
      fakeAsync(() => {
        const query = returnUrl === null ? '' : '?returnUrl=' + encodeURIComponent(returnUrl);
        expect(landing('/login' + query)).toBe('/');
      }),
    );
  }

  it('goes Home when the sign-in was not on the sign-in page', fakeAsync(() => {
    expect(landing('/register?returnUrl=%2Fkb')).toBe('/');
  }));

  for (const page of ['/register', '/recover-account?token=t']) {
    it(
      'opens sign-in with no way back from ' + page,
      fakeAsync(() => {
        void router.navigateByUrl(page);
        tick();
        service.signIn();
        tick();
        expect(router.url).toBe('/login');
      }),
    );
  }

  for (const [who, lands] of [
    ['reader', '/kb'],
    ['other', '/'],
  ]) {
    it(
      'sends ' + who + ' to ' + lands + ' after the session of reader',
      fakeAsync(() => {
        // The refused request's name, while shared storage already names another tab's account.
        signedInAs('other');
        endedOnKb('reader');
        signedInAs(who);
        expect(landing('/login?returnUrl=%2Fkb')).toBe(lands);
      }),
    );
  }

  it('reads the name from storage when none is given, and forgets it once used', fakeAsync(() => {
    signedInAs('reader');
    endedOnKb();
    service.sessionEnded(null);
    signedInAs('other');
    expect(landing('/login?returnUrl=%2Fkb')).toBe('/');
    expect(landing('/login?returnUrl=%2Fkb')).toBe('/kb');
  }));

  it('remembers the ended account where the browser refuses to store it', fakeAsync(() => {
    spyOn(Storage.prototype, 'setItem').and.throwError('QuotaExceededError');
    // Auth effects clear the session after this call: it must not throw.
    expect(() => endedOnKb('reader')).not.toThrow();
    (Storage.prototype.setItem as jasmine.Spy).and.callThrough();
    signedInAs('other');
    expect(landing('/login?returnUrl=%2Fkb')).toBe('/');
  }));

  it('steps back to the page it left, in place of standing it in the history twice', fakeAsync(() => {
    const location = TestBed.inject(Location);
    const back = spyOn(location, 'back');
    void router.navigateByUrl('/kb');
    tick();
    service.signIn();
    tick();
    service.finish();
    expect(back).toHaveBeenCalledTimes(1);
  }));

  it('sends another account Home from the page the last session ended on', fakeAsync(() => {
    endedOnKb('A');
    signedInAs('B');
    expect(landing('/login?returnUrl=%2Fkb')).toBe('/');
  }));

  it('gives another account the page it chose itself', fakeAsync(() => {
    endedOnKb('A');
    signedInAs('B');
    expect(landing('/login?returnUrl=%2Fother')).toBe('/other');
  }));

  it('forgets the ended session once a guest moves on to another page', fakeAsync(() => {
    endedOnKb('A');
    for (const page of ['/elsewhere', '/kb']) {
      void router.navigateByUrl(page);
      tick();
    }
    signedInAs('B');
    expect(landing('/login?returnUrl=%2Fkb')).toBe('/kb');
  }));

  function go(url: string) {
    void router.navigateByUrl(url);
    tick();
  }

  /** `A`'s stored session is refused at the app's start, before the router has an address. */
  function endedAtStart(address: string, first: string) {
    TestBed.inject(Location).go(address);
    service.sessionEnded('A');
    go(first);
  }

  for (const [page, address, first, back] of [
    // The guard of a signed-in page sends the reader to sign in, with the page to return to.
    ['a guarded page', '/deck/1', '/login?returnUrl=%2Fdeck%2F1', '%2Fdeck%2F1'],
    ['a public page', '/community/forum', '/community/forum', '%2Fcommunity%2Fforum'],
    ['a redirecting address', '/forum', '/forum', '%2Fcommunity%2Fforum'],
  ]) {
    for (const [who, lands] of [
      ['A', decodeURIComponent(back)],
      ['B', '/'],
    ]) {
      it(
        'sends ' + who + ' on from a start that ended a session on ' + page,
        fakeAsync(() => {
          endedAtStart(address, first);
          signedInAs(who);
          expect(landing('/login?returnUrl=' + back)).toBe(lands);
        }),
      );
    }
  }

  for (const [name, pages] of [
    ['the query changes', ['/kb?q=ward#top']],
    ['a guest passes through the sign-in pages', ['/register', '/recover-account?token=t']],
  ] as const) {
    it(
      'still holds the ended page where ' + name,
      fakeAsync(() => {
        endedOnKb('A');
        pages.forEach(go);
        signedInAs('B');
        expect(landing('/login?returnUrl=%2Fkb')).toBe('/');
      }),
    );
  }

  it('hands the words to the page stepped back to, and to no later one', fakeAsync(() => {
    spyOn(TestBed.inject(Location), 'back');
    const keep = () =>
      TestBed.runInInjectionContext(() => service.keep(new PageComponent(), () => 'Sol Ring'));
    const go = (address: string) => {
      void router.navigateByUrl(address);
      tick();
    };
    go('/kb');
    keep();
    service.signIn();
    tick();
    service.finish();
    // The step back itself, then the reader going on, with the words not yet asked for:
    // asking takes them.
    go('/kb');
    go('/elsewhere');
    expect(keep()).toBeUndefined();
  }));

  it('replaces the sign-in page when the page is not behind it', fakeAsync(() => {
    const back = spyOn(TestBed.inject(Location), 'back');
    expect(landing('/login?returnUrl=%2Fkb')).toBe('/kb');
    expect(back).not.toHaveBeenCalled();
  }));
});
