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
import { PublishWindow } from './publish-window';

describe('ForumEffects — a publish or comment that failed (MtgEngine#1066)', () => {
  const cases: [number, unknown, string][] = [
    [500, null, 'Something went wrong'],
    [0, new ProgressEvent('error'), 'Cannot reach the server'],
    [
      429,
      { detail: 'Too many requests. Try again in 37 seconds.' },
      'Too many requests. Try again in 37 seconds.',
    ],
    [404, null, 'Not found'],
  ];

  const effects = (status: number, body: unknown) => {
    const error = new HttpErrorResponse({ status, error: body, url: '/api/forum' });
    const actions = new Subject<Action>();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ForumEffects,
        provideMockStore(),
        provideMockActions(() => actions),
        {
          provide: ForumApiService,
          useValue: {
            publishDeck: () => throwError(() => error),
            addComment: () => throwError(() => error),
          },
        },
        { provide: ToastService, useValue: {} },
      ],
    });
    return { actions, effects: TestBed.inject(ForumEffects) };
  };

  for (const [status, body, said] of cases) {
    it(`says why a publish failed with ${status}, not the request's own text`, () => {
      const { actions, effects: under } = effects(status, body);
      const seen: Action[] = [];
      under.publishDeck$.subscribe((a) => seen.push(a));
      actions.next(ForumActions.publishDeck({ deckId: 'd1', description: '' }));
      expect(seen).toEqual([ForumActions.publishDeckFailure({ error: said, deckId: 'd1' })]);
    });

    it(`says why a comment failed with ${status}, not the request's own text`, () => {
      const { actions, effects: under } = effects(status, body);
      const seen: Action[] = [];
      under.addComment$.subscribe((a) => seen.push(a));
      actions.next(ForumActions.addComment({ postId: 'p1', content: 'x' }));
      expect(seen).toEqual([ForumActions.addCommentFailure({ error: said })]);
    });
  }
});

describe('ForumEffects — a refusal is said once (MtgEngine#1128)', () => {
  it("toasts a refused publication unless that deck's window is open, and other refusals always", () => {
    const actions = new Subject<Action>();
    const error = jasmine.createSpy('error');
    TestBed.configureTestingModule({
      providers: [
        ForumEffects,
        provideMockStore(),
        provideMockActions(() => actions),
        { provide: ForumApiService, useValue: {} },
        { provide: ToastService, useValue: { error } },
      ],
    });
    TestBed.inject(ForumEffects).notifyFailure$.subscribe();
    const shown = TestBed.inject(PublishWindow);

    const refused = ForumActions.publishDeckFailure({ error: 'Deck not found', deckId: 'a' });

    shown.deckId = 'a';
    actions.next(refused);
    expect(error).not.toHaveBeenCalled();
    actions.next(ForumActions.addCommentFailure({ error: 'Comment refused' }));
    expect(error.calls.allArgs()).toEqual([['Comment refused']]);

    // Another deck's window is open: it must not swallow this one.
    shown.deckId = 'b';
    actions.next(refused);
    shown.deckId = null;
    actions.next(refused);
    expect(error.calls.allArgs()).toEqual([
      ['Comment refused'],
      ['Deck not found'],
      ['Deck not found'],
    ]);
  });
});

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
