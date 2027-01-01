import { Component } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideMockActions } from '@ngrx/effects/testing';
import { Action } from '@ngrx/store';
import { provideMockStore } from '@ngrx/store/testing';
import { Subject } from 'rxjs';
import { ForumApiService } from '../../services/forum-api.service';
import { ToastService } from '../../services/toast.service';
import { AuthActions } from '../auth/auth.actions';
import { ForumActions } from './forum.actions';
import { ForumEffects } from './forum.effects';

@Component({ standalone: true, template: '' })
class PageComponent {}

describe('ForumEffects, reading again after an ended session', () => {
  /** What is read again when `logout` arrives on `address`. */
  function readAgain(address: string, logout = AuthActions.logout(true)): Action[] {
    const actions = new Subject<Action>();
    TestBed.configureTestingModule({
      providers: [
        ForumEffects,
        provideRouter([
          {
            path: 'community',
            children: [
              { path: 'forum', component: PageComponent },
              { path: 'players', component: PageComponent },
            ],
          },
          { path: 'forum/:id', component: PageComponent },
          { path: 'other/:id', component: PageComponent },
        ]),
        provideMockStore(),
        provideMockActions(() => actions),
        { provide: ForumApiService, useValue: {} },
        { provide: ToastService, useValue: {} },
      ],
    });
    const seen: Action[] = [];
    TestBed.inject(ForumEffects).expiredRead$.subscribe((action) => seen.push(action));
    void TestBed.inject(Router).navigateByUrl(address);
    tick();
    actions.next(logout);
    return seen;
  }

  it('reads the list again on the list', fakeAsync(() => {
    expect(readAgain('/community/forum')).toEqual([ForumActions.loadPosts()]);
  }));

  it('reads the post again on the post', fakeAsync(() => {
    expect(readAgain('/forum/abc')).toEqual([ForumActions.loadPost({ id: 'abc' })]);
  }));

  for (const address of ['/community/players', '/other/abc']) {
    it(
      'reads nothing on ' + address,
      fakeAsync(() => expect(readAgain(address)).toEqual([])),
    );
  }

  it('reads nothing after a sign-out the reader asked for', fakeAsync(() => {
    expect(readAgain('/forum/abc', AuthActions.logout())).toEqual([]);
  }));
});
