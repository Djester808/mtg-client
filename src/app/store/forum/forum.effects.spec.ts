import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideMockActions } from '@ngrx/effects/testing';
import { Action } from '@ngrx/store';
import { provideMockStore } from '@ngrx/store/testing';
import { Subject, throwError } from 'rxjs';
import { ForumApiService } from '../../services/forum-api.service';
import { ToastService } from '../../services/toast.service';
import { ForumActions } from './forum.actions';
import { ForumEffects } from './forum.effects';

describe('ForumEffects — a post that did not load', () => {
  it('carries the wait from a 429 into the failure', (done) => {
    const error = new HttpErrorResponse({
      status: 429,
      error: { detail: 'Too many requests. Try again in 37 seconds.' },
    });
    const actions = new Subject<Action>();
    TestBed.configureTestingModule({
      providers: [
        ForumEffects,
        provideMockStore(),
        provideMockActions(() => actions),
        { provide: ForumApiService, useValue: { getPost: () => throwError(() => error) } },
        { provide: ToastService, useValue: {} },
      ],
    });
    TestBed.inject(ForumEffects).loadPost$.subscribe((action) => {
      expect(action).toEqual(
        ForumActions.loadPostFailure({
          error: 'Too many requests. Try again in 37 seconds.',
          status: 429,
          id: 'p1',
        }),
      );
      done();
    });
    actions.next(ForumActions.loadPost({ id: 'p1' }));
  });
});
