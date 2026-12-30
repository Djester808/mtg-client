import { Action } from '@ngrx/store';
import { forumReducer, ForumState } from './forum.reducer';
import { ForumActions } from './forum.actions';
import { AuthActions } from '../auth/auth.actions';
import { ForumPostSummary, ForumPostDetail, ForumComment } from '../../models/forum.models';

function initialState(): ForumState {
  return {
    posts: [],
    activePost: null,
    loading: false,
    postLoading: false,
    publishing: [],
    error: null,
    postsOffset: 0,
    morePosts: false,
    commentsOffset: 0,
    moreComments: false,
    commentsLoading: false,
    commentsSending: [],
    editsSending: [],
  };
}

function makePost(overrides: Partial<ForumPostSummary> = {}): ForumPostSummary {
  return {
    id: 'post-1',
    deckId: 'deck-1',
    authorUsername: 'player1',
    deckName: 'My Deck',
    deckCoverUri: null,
    deckFormat: 'commander',
    description: null,
    colorIdentity: ['R', 'G'],
    cardCount: 100,
    commentCount: 0,
    publishedAt: '2024-01-01T00:00:00Z',
    ...overrides,
  };
}

function makePostDetail(overrides: Partial<ForumPostDetail> = {}): ForumPostDetail {
  return {
    id: 'post-1',
    deckId: 'deck-1',
    authorUsername: 'player1',
    deckName: 'My Deck',
    deckCoverUri: null,
    deckFormat: 'commander',
    commanderOracleId: null,
    commanderImageUri: null,
    commanderName: null,
    description: null,
    colorIdentity: ['R', 'G'],
    publishedAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-01T00:00:00Z',
    cards: [],
    comments: [],
    ...overrides,
  };
}

function makeComment(overrides: Partial<ForumComment> = {}): ForumComment {
  return {
    id: 'comment-1',
    authorUsername: 'player1',
    content: 'Great deck!',
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('forumReducer', () => {
  // ── loadPosts ─────────────────────────────────────────────────────────────

  it('sets loading on loadPosts', () => {
    const s = forumReducer(initialState(), ForumActions.loadPosts());
    expect(s.loading).toBeTrue();
    expect(s.error).toBeNull();
  });

  it('stores posts and clears loading on loadPostsSuccess', () => {
    const posts = [makePost()];
    const s = forumReducer(
      { ...initialState(), loading: true },
      ForumActions.loadPostsSuccess({ posts }),
    );
    expect(s.loading).toBeFalse();
    expect(s.posts).toEqual(posts);
  });

  it('stores error and clears loading on loadPostsFailure', () => {
    const s = forumReducer(
      { ...initialState(), loading: true },
      ForumActions.loadPostsFailure({ error: 'network error' }),
    );
    expect(s.loading).toBeFalse();
    expect(s.error).toBe('network error');
  });

  // ── loadPost ──────────────────────────────────────────────────────────────

  it('clears activePost and sets postLoading on loadPost', () => {
    const base = { ...initialState(), activePost: makePostDetail() };
    const s = forumReducer(base, ForumActions.loadPost({ id: 'post-1' }));
    expect(s.postLoading).toBeTrue();
    expect(s.activePost).toBeNull();
  });

  it('stores activePost on loadPostSuccess', () => {
    const post = makePostDetail();
    const s = forumReducer(
      { ...initialState(), postLoading: true },
      ForumActions.loadPostSuccess({ post }),
    );
    expect(s.postLoading).toBeFalse();
    expect(s.activePost).toEqual(post);
  });

  it('stores error and clears postLoading on loadPostFailure', () => {
    const s = forumReducer(
      { ...initialState(), postLoading: true },
      ForumActions.loadPostFailure({ error: 'not found' }),
    );
    expect(s.postLoading).toBeFalse();
    expect(s.error).toBe('not found');
  });

  it('keeps a 429 wait with the post that failed', () => {
    const s = forumReducer(
      initialState(),
      ForumActions.loadPostFailure({
        error: 'Too many requests. Try again in 37 seconds.',
        status: 429,
        id: 'p1',
      }),
    );
    expect(s.postFailure).toEqual({
      id: 'p1',
      message: 'Too many requests. Try again in 37 seconds.',
      missing: false,
    });
  });

  // ── publishDeck ───────────────────────────────────────────────────────────

  it('holds each deck being published, oldest first, and ends one per answer', () => {
    const two = [
      ForumActions.publishDeck({ deckId: 'a', description: null }),
      ForumActions.publishDeck({ deckId: 'b', description: null }),
    ].reduce(forumReducer, { ...initialState(), error: 'old' });
    expect(two.publishing).toEqual(['a', 'b']);
    expect(two.error).toBeNull();

    const refused = forumReducer(
      two,
      ForumActions.publishDeckFailure({ error: 'no', deckId: 'a' }),
    );
    expect(refused.publishing).toEqual(['b']);
    const published = forumReducer(
      refused,
      ForumActions.publishDeckSuccess({ post: makePost({ deckId: 'b' }) }),
    );
    expect(published.publishing).toEqual([]);
    expect(published.error).withContext("a's refusal is not b's").toBeNull();
  });

  it('forgets what was being published when the session changes', () => {
    const s = forumReducer({ ...initialState(), publishing: ['a'] }, AuthActions.logout());
    expect(s.publishing).toEqual([]);
  });

  it('prepends new post on publishDeckSuccess when not already in list', () => {
    const existing = makePost({ id: 'old' });
    const newPost = makePost({ id: 'new-post' });
    const s = forumReducer(
      { ...initialState(), posts: [existing] },
      ForumActions.publishDeckSuccess({ post: newPost }),
    );
    expect(s.publishing).toEqual([]);
    expect(s.posts[0].id).toBe('new-post');
    expect(s.posts).toHaveSize(2);
  });

  it('replaces existing post on publishDeckSuccess when id matches', () => {
    const original = makePost({ id: 'post-1', cardCount: 50 });
    const updated = makePost({ id: 'post-1', cardCount: 100 });
    const s = forumReducer(
      { ...initialState(), posts: [original] },
      ForumActions.publishDeckSuccess({ post: updated }),
    );
    expect(s.posts).toHaveSize(1);
    expect(s.posts[0].cardCount).toBe(100);
  });

  it('stores the error and ends the request on publishDeckFailure', () => {
    const s = forumReducer(
      { ...initialState(), publishing: ['deck-1'] },
      ForumActions.publishDeckFailure({ error: 'unauthorized', deckId: 'deck-1' }),
    );
    expect(s.publishing).toEqual([]);
    expect(s.error).toBe('unauthorized');
  });

  // ── deletePost ────────────────────────────────────────────────────────────

  it('removes post from list on deletePostSuccess', () => {
    const base = { ...initialState(), posts: [makePost({ id: 'p1' }), makePost({ id: 'p2' })] };
    const s = forumReducer(base, ForumActions.deletePostSuccess({ id: 'p1' }));
    expect(s.posts).toHaveSize(1);
    expect(s.posts[0].id).toBe('p2');
  });

  it('clears activePost on deletePostSuccess when ids match', () => {
    const base = { ...initialState(), activePost: makePostDetail({ id: 'p1' }) };
    const s = forumReducer(base, ForumActions.deletePostSuccess({ id: 'p1' }));
    expect(s.activePost).toBeNull();
  });

  it('preserves activePost on deletePostSuccess when ids do not match', () => {
    const active = makePostDetail({ id: 'p2' });
    const base = { ...initialState(), activePost: active };
    const s = forumReducer(base, ForumActions.deletePostSuccess({ id: 'p1' }));
    expect(s.activePost).toBe(active);
  });

  // ── addComment ────────────────────────────────────────────────────────────

  it('appends comment to activePost on addCommentSuccess', () => {
    const base = { ...initialState(), activePost: makePostDetail({ comments: [] }) };
    const comment = makeComment();
    const s = forumReducer(base, ForumActions.addCommentSuccess({ comment, postId: 'post-1' }));
    expect(s.activePost!.comments).toHaveSize(1);
    expect(s.activePost!.comments[0]).toEqual(comment);
  });

  it('does not mutate existing comments array on addCommentSuccess', () => {
    const c1 = makeComment({ id: 'c1' });
    const base = { ...initialState(), activePost: makePostDetail({ comments: [c1] }) };
    const c2 = makeComment({ id: 'c2' });
    const s = forumReducer(base, ForumActions.addCommentSuccess({ postId: 'post-1', comment: c2 }));
    expect(s.activePost!.comments).toHaveSize(2);
    expect(base.activePost!.comments).toHaveSize(1); // original unchanged
  });

  it('returns same state reference on addCommentSuccess when activePost is null', () => {
    const base = initialState();
    const s = forumReducer(
      base,
      ForumActions.addCommentSuccess({ postId: 'post-1', comment: makeComment() }),
    );
    expect(s).toBe(base);
  });

  // ── updateComment ─────────────────────────────────────────────────────────

  it('replaces comment by id on updateCommentSuccess', () => {
    const original = makeComment({ id: 'c1', content: 'original' });
    const base = { ...initialState(), activePost: makePostDetail({ comments: [original] }) };
    const updated = makeComment({ id: 'c1', content: 'updated' });
    const s = forumReducer(
      base,
      ForumActions.updateCommentSuccess({ postId: 'post-1', comment: updated }),
    );
    expect(s.activePost!.comments[0].content).toBe('updated');
    expect(s.activePost!.comments).toHaveSize(1);
  });

  it('leaves other comments unchanged on updateCommentSuccess', () => {
    const c1 = makeComment({ id: 'c1', content: 'first' });
    const c2 = makeComment({ id: 'c2', content: 'second' });
    const base = { ...initialState(), activePost: makePostDetail({ comments: [c1, c2] }) };
    const updatedC1 = makeComment({ id: 'c1', content: 'changed' });
    const s = forumReducer(
      base,
      ForumActions.updateCommentSuccess({ postId: 'post-1', comment: updatedC1 }),
    );
    expect(s.activePost!.comments[1].content).toBe('second');
  });

  it('returns same state reference on updateCommentSuccess when activePost is null', () => {
    const base = initialState();
    const s = forumReducer(
      base,
      ForumActions.updateCommentSuccess({ postId: 'post-1', comment: makeComment() }),
    );
    expect(s).toBe(base);
  });

  // ── deleteComment ─────────────────────────────────────────────────────────

  it('removes comment by id on deleteCommentSuccess', () => {
    const c1 = makeComment({ id: 'c1' });
    const c2 = makeComment({ id: 'c2' });
    const base = { ...initialState(), activePost: makePostDetail({ comments: [c1, c2] }) };
    const s = forumReducer(
      base,
      ForumActions.deleteCommentSuccess({ postId: 'post-1', commentId: 'c1' }),
    );
    expect(s.activePost!.comments).toHaveSize(1);
    expect(s.activePost!.comments[0].id).toBe('c2');
  });

  it('drops a comment the member hid or reported, only from that post (MtgEngine#139)', () => {
    const c1 = makeComment({ id: 'c1' });
    const c2 = makeComment({ id: 'c2' });
    const base = { ...initialState(), activePost: makePostDetail({ comments: [c1, c2] }) };
    const s = forumReducer(base, ForumActions.commentHidden({ postId: 'post-1', commentId: 'c2' }));
    expect(s.activePost!.comments.map((c) => c.id)).toEqual(['c1']);
    const other = forumReducer(
      base,
      ForumActions.commentHidden({ postId: 'other-post', commentId: 'c2' }),
    );
    expect(other).toBe(base);
  });

  it('drops every comment by a blocked author from the open post only', () => {
    const base = {
      ...initialState(),
      activePost: makePostDetail({
        id: 'post-1',
        comments: [
          makeComment({ id: 'c1', authorUsername: 'alice' }),
          makeComment({ id: 'c2', authorUsername: 'bob' }),
          makeComment({ id: 'c3', authorUsername: 'alice' }),
        ],
      }),
    };
    const s = forumReducer(
      base,
      ForumActions.commentAuthorBlocked({ postId: 'post-1', username: 'alice' }),
    );
    expect(s.activePost!.comments.map((c) => c.id)).toEqual(['c2']);
    expect(
      forumReducer(base, ForumActions.commentAuthorBlocked({ postId: 'other', username: 'alice' })),
    ).toBe(base);
    const empty = initialState();
    expect(
      forumReducer(
        empty,
        ForumActions.commentAuthorBlocked({ postId: 'post-1', username: 'alice' }),
      ),
    ).toBe(empty);
  });

  it('returns same state reference on deleteCommentSuccess when activePost is null', () => {
    const base = initialState();
    const s = forumReducer(
      base,
      ForumActions.deleteCommentSuccess({ postId: 'post-1', commentId: 'c1' }),
    );
    expect(s).toBe(base);
  });
});

describe('forum pagination and late writes', () => {
  it('ignores a comment response for a different active post', () => {
    const state = { ...initialState(), activePost: makePostDetail({ id: 'new-post' }) };
    expect(
      forumReducer(
        state,
        ForumActions.addCommentSuccess({ postId: 'old-post', comment: makeComment() }),
      ),
    ).toBe(state);
  });
  it('appends and deduplicates paged posts without hiding later pages', () => {
    const posts = Array.from({ length: 50 }, (_, i) => makePost({ id: String(i) }));
    const first = forumReducer(initialState(), ForumActions.loadPostsSuccess({ posts }));
    expect(first.morePosts).toBeTrue();
    expect(first.postsOffset).toBe(50);
    const next = forumReducer(
      first,
      ForumActions.loadPostsSuccess({ posts: [posts[49], makePost({ id: '50' })], offset: 50 }),
    );
    expect(next.posts.length).toBe(51);
    expect(next.morePosts).toBeFalse();
    expect(next.postsOffset).toBe(52);
  });
  it('ignores a comment page after navigating to another post', () => {
    const state = { ...initialState(), activePost: makePostDetail({ id: 'new' }) };
    expect(
      forumReducer(
        state,
        ForumActions.loadMoreCommentsSuccess({ id: 'old', comments: [makeComment()], offset: 50 }),
      ),
    ).toBe(state);
  });
});

describe('forumReducer: what is on its way (MtgEngine#1090)', () => {
  const run = (...actions: Action[]) =>
    actions.reduce(forumReducer, forumReducer(undefined, { type: 'init' }));
  const add = (postId: string) => ForumActions.addComment({ postId, content: 'x' });
  const edit = (commentId: string) =>
    ForumActions.updateComment({ postId: 'p', commentId, content: 'x' });
  const comment = { id: 'c', authorUsername: 'a', content: 'x', createdAt: '', updatedAt: '' };

  it('ends the oldest new comment on each answer, success or failure', () => {
    const two = [add('p1'), add('p2')];
    expect(run(...two).commentsSending).toEqual(['p1', 'p2']);
    const failed = run(...two, ForumActions.addCommentFailure({ error: 'no' }));
    expect(failed.commentsSending).toEqual(['p2']);
    const posted = run(...two, ForumActions.addCommentSuccess({ postId: 'p1', comment }));
    expect(posted.commentsSending).toEqual(['p2']);
  });

  it('ends the oldest edit on each answer, apart from the new comments', () => {
    const sent = [add('p1'), edit('c1'), edit('c2')];
    const failed = run(...sent, ForumActions.updateCommentFailure({ error: 'no' }));
    expect(failed.editsSending).toEqual(['c2']);
    expect(failed.commentsSending).toEqual(['p1']);
    const saved = run(...sent, ForumActions.updateCommentSuccess({ postId: 'p', comment }));
    expect(saved.editsSending).toEqual(['c2']);
  });

  for (const change of [
    AuthActions.logout(),
    AuthActions.loginSuccess({ token: 't', username: 'u' }),
    AuthActions.registerSuccess({ token: 't', username: 'u' }),
  ]) {
    it('waits for nothing after ' + change.type, () => {
      const state = run(add('p1'), edit('c1'), change);
      expect([state.commentsSending, state.editsSending]).toEqual([[], []]);
    });
  }
});
