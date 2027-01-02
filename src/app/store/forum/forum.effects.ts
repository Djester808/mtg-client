import { inject } from '@angular/core';
import { OwnerDraftsService } from '../../services/owner-drafts.service';
import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { selectActiveForumPost } from './forum.selectors';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import {
  EMPTY,
  filter,
  Observable,
  catchError,
  map,
  concatMap,
  of,
  switchMap,
  tap,
  takeUntil,
  repeat,
  withLatestFrom,
} from 'rxjs';
import { AuthActions } from '../auth/auth.actions';
import { ForumActions } from './forum.actions';
import { ForumApiService } from '../../services/forum-api.service';
import { PublishWindow } from './publish-window';
import { ToastService } from '../../services/toast.service';
import { describeHttpError, loadFailure, signInOnly } from '../../utils/http-error.utils';
import {
  CommentDraft,
  clearSent,
  markSent,
  removePostDrafts,
  settleSent,
} from '../../utils/draft-after-send';

@Injectable()
export class ForumEffects {
  private readonly sessionBoundary$ = this.actions$.pipe(
    ofType(AuthActions.logout, AuthActions.loginSuccess, AuthActions.registerSuccess),
  );
  private readonly store = inject(Store);
  private readonly drafts = inject(OwnerDraftsService);
  private readonly publishWindow = inject(PublishWindow);

  /**
   * Marks the draft as sent and unanswered, then as answered. Here, not in the page: the reader
   * may have left it. A lost connection, a 502 or a 504 is no answer, so the mark stays; a send
   * made while the browser is offline goes nowhere, so it gets none.
   */
  private marked<T>(scope: CommentDraft, id: string, text: string, send$: Observable<T>) {
    if (navigator.onLine) markSent(this.drafts, scope, id, text);
    return send$.pipe(
      tap({
        next: () => settleSent(this.drafts, scope, id, text),
        error: ({ status }) => {
          if (status && status !== 502 && status !== 504) clearSent(this.drafts, scope, id);
        },
      }),
    );
  }

  // Session teardown cancels the read and clears private rows. Anyone may read a
  // shared deck and the list, so the still-open public page asks again as a guest.
  expiredRead$ = createEffect(() =>
    this.actions$.pipe(
      ofType(AuthActions.logout),
      filter(({ expired }) => !!expired),
      switchMap(() => {
        const route = this.router.routerState.snapshot.root.firstChild;
        if (route?.firstChild?.routeConfig?.path === 'forum') return of(ForumActions.loadPosts());
        if (route?.routeConfig?.path === 'forum/:id')
          return of(ForumActions.loadPost({ id: route.params['id'] }));
        return EMPTY;
      }),
    ),
  );

  loadPosts$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ForumActions.loadPosts, ForumActions.loadMorePosts),
      switchMap((action) =>
        this.api.getPosts('offset' in action ? action.offset : 0).pipe(
          takeUntil(
            this.actions$.pipe(
              ofType(AuthActions.logout, AuthActions.loginSuccess, AuthActions.registerSuccess),
            ),
          ),
          map((posts) =>
            ForumActions.loadPostsSuccess({
              posts,
              offset: 'offset' in action ? action.offset : 0,
            }),
          ),
          catchError((err) =>
            of(
              ForumActions.loadPostsFailure({
                error: loadFailure(err).message,
                offset: 'offset' in action ? action.offset : 0,
                ...signInOnly(loadFailure(err)),
              }),
            ),
          ),
        ),
      ),
      takeUntil(this.sessionBoundary$),
      repeat(),
    ),
  );

  loadPost$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ForumActions.loadPost),
      switchMap(({ id }) =>
        this.api.getPost(id).pipe(
          takeUntil(
            this.actions$.pipe(
              ofType(AuthActions.logout, AuthActions.loginSuccess, AuthActions.registerSuccess),
            ),
          ),
          map((post) => ForumActions.loadPostSuccess({ post })),
          catchError((err) =>
            of(
              ForumActions.loadPostFailure({
                error: loadFailure(err).message,
                status: err.status,
                id,
                ...signInOnly(loadFailure(err)),
              }),
            ),
          ),
        ),
      ),
      takeUntil(this.sessionBoundary$),
      repeat(),
    ),
  );

  loadMoreComments$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ForumActions.loadMoreComments),
      switchMap(({ id, offset }) =>
        this.api.getPost(id, offset).pipe(
          map((post) =>
            ForumActions.loadMoreCommentsSuccess({ id, offset, comments: post.comments }),
          ),
          catchError((err) => {
            const failure = loadFailure(err);
            const signIn = signInOnly(failure);
            return of(
              ForumActions.loadMoreCommentsFailure({
                id,
                error: signIn.kind ? failure.message : "More comments didn't load. Try again.",
                ...signIn,
              }),
            );
          }),
          takeUntil(
            this.actions$.pipe(
              ofType(
                ForumActions.loadPost,
                AuthActions.logout,
                AuthActions.loginSuccess,
                AuthActions.registerSuccess,
              ),
            ),
          ),
        ),
      ),
    ),
  );

  publishDeck$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ForumActions.publishDeck),
      concatMap(({ deckId, description }) =>
        this.api.publishDeck(deckId, description).pipe(
          takeUntil(
            this.actions$.pipe(
              ofType(AuthActions.logout, AuthActions.loginSuccess, AuthActions.registerSuccess),
            ),
          ),
          map((post) => ForumActions.publishDeckSuccess({ post })),
          catchError((err) =>
            of(ForumActions.publishDeckFailure({ error: describeHttpError(err), deckId })),
          ),
        ),
      ),
      takeUntil(this.sessionBoundary$),
      repeat(),
    ),
  );

  navigateAfterPublish$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(ForumActions.publishDeckSuccess),
        tap(({ post }) => {
          this.drafts.remove('publish', post.deckId);
          void this.router.navigate(['/forum', post.id]);
        }),
      ),
    { dispatch: false },
  );

  deletePost$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ForumActions.deletePost),
      withLatestFrom(this.store.select(selectActiveForumPost)),
      concatMap(([{ id }, post]) =>
        this.api.deletePost(id).pipe(
          tap(() => removePostDrafts(this.drafts, id, post?.id === id ? post.comments : [])),
          takeUntil(
            this.actions$.pipe(
              ofType(AuthActions.logout, AuthActions.loginSuccess, AuthActions.registerSuccess),
            ),
          ),
          map(() => ForumActions.deletePostSuccess({ id })),
          catchError((err) =>
            of(ForumActions.deletePostFailure({ error: describeHttpError(err) })),
          ),
        ),
      ),
      takeUntil(this.sessionBoundary$),
      repeat(),
    ),
  );

  navigateAfterDelete$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(ForumActions.deletePostSuccess),
        tap(() => this.router.navigate(['/forum'])),
      ),
    { dispatch: false },
  );

  addComment$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ForumActions.addComment),
      concatMap(({ postId, content }) =>
        this.marked('comment', postId, content, this.api.addComment(postId, content)).pipe(
          takeUntil(
            this.actions$.pipe(
              ofType(AuthActions.logout, AuthActions.loginSuccess, AuthActions.registerSuccess),
            ),
          ),
          map((comment) => ForumActions.addCommentSuccess({ comment, postId })),
          catchError((err) =>
            of(ForumActions.addCommentFailure({ error: describeHttpError(err) })),
          ),
        ),
      ),
      takeUntil(this.sessionBoundary$),
      repeat(),
    ),
  );

  updateComment$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ForumActions.updateComment),
      concatMap(({ postId, commentId, content }) =>
        this.marked(
          'comment-edit',
          commentId,
          content,
          this.api.updateComment(postId, commentId, content),
        ).pipe(
          takeUntil(
            this.actions$.pipe(
              ofType(AuthActions.logout, AuthActions.loginSuccess, AuthActions.registerSuccess),
            ),
          ),
          map((comment) => ForumActions.updateCommentSuccess({ comment, postId })),
          catchError((err) =>
            of(ForumActions.updateCommentFailure({ error: describeHttpError(err) })),
          ),
        ),
      ),
      takeUntil(this.sessionBoundary$),
      repeat(),
    ),
  );

  deleteComment$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ForumActions.deleteComment),
      concatMap(({ postId, commentId }) =>
        this.api.deleteComment(postId, commentId).pipe(
          tap(() => this.drafts.remove('comment-edit', commentId)),
          takeUntil(
            this.actions$.pipe(
              ofType(AuthActions.logout, AuthActions.loginSuccess, AuthActions.registerSuccess),
            ),
          ),
          map(() => ForumActions.deleteCommentSuccess({ commentId, postId })),
          catchError((err) =>
            of(ForumActions.deleteCommentFailure({ error: describeHttpError(err) })),
          ),
        ),
      ),
      takeUntil(this.sessionBoundary$),
      repeat(),
    ),
  );

  notifyFailure$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(
          ForumActions.publishDeckFailure,
          ForumActions.deletePostFailure,
          ForumActions.addCommentFailure,
          ForumActions.updateCommentFailure,
          ForumActions.deleteCommentFailure,
          ForumActions.loadMoreCommentsFailure,
        ),
        tap((failure) => {
          if ('deckId' in failure && failure.deckId === this.publishWindow.deckId) return;
          // The panel under the comments says it, with Sign in.
          if ('kind' in failure && failure.kind === 'sign-in') return;
          this.toast.error(failure.error);
        }),
      ),
    { dispatch: false },
  );

  constructor(
    private actions$: Actions,
    private api: ForumApiService,
    private router: Router,
    private toast: ToastService,
  ) {}
}
