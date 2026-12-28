import { createReducer, on } from '@ngrx/store';
import { ForumPostSummary, ForumPostDetail } from '../../models/forum.models';
import { ForumActions } from './forum.actions';

export interface ForumState {
  posts: ForumPostSummary[];
  activePost: ForumPostDetail | null;
  loading: boolean;
  postLoading: boolean;
  postFailure?: { id?: string; missing: boolean; message: string };
  postsFailure?: { message: string; offset: number };
  publishLoading: boolean;
  error: string | null;
  postsOffset: number;
  morePosts: boolean;
  commentsOffset: number;
  moreComments: boolean;
  commentsLoading: boolean;
}

const initialState: ForumState = {
  posts: [],
  activePost: null,
  loading: false,
  postLoading: false,
  publishLoading: false,
  error: null,
  postsOffset: 0,
  morePosts: false,
  commentsOffset: 0,
  moreComments: false,
  commentsLoading: false,
};

export const forumReducer = createReducer(
  initialState,

  on(ForumActions.loadPosts, ForumActions.loadMorePosts, (state, action) => ({
    ...state,
    postsFailure:
      state.postsFailure?.offset === ('offset' in action ? action.offset : 0)
        ? state.postsFailure
        : undefined,
    loading: true,
    error: null,
  })),
  on(ForumActions.loadPostsSuccess, (state, { posts, offset = 0 }) => ({
    ...state,
    loading: false,
    error: null,
    postsFailure: undefined,
    postsOffset: offset + posts.length,
    morePosts: posts.length === 50,
    posts:
      offset === 0
        ? posts
        : [...state.posts, ...posts.filter((p) => !state.posts.some((old) => old.id === p.id))],
  })),
  on(ForumActions.loadPostsFailure, (state, { error, offset = 0 }) => ({
    ...state,
    loading: false,
    postsFailure: { offset, message: error },
    error,
  })),

  on(ForumActions.loadPost, (state, { id }) => ({
    ...state,
    postFailure: state.postFailure?.id === id ? state.postFailure : undefined,
    postLoading: true,
    error: null,
    activePost: null,
    commentsOffset: 0,
    moreComments: false,
    commentsLoading: false,
  })),
  on(ForumActions.loadPostSuccess, (state, { post }) => ({
    ...state,
    postLoading: false,
    postFailure: undefined,
    activePost: post,
    commentsOffset: post.comments.length,
    moreComments: post.comments.length === 50,
  })),
  on(ForumActions.loadPostFailure, (state, { error, id, status }) => ({
    ...state,
    postLoading: false,
    postFailure: { id, message: error, missing: status === 404 },
    error,
  })),

  on(ForumActions.loadMoreComments, (state) => ({ ...state, commentsLoading: true })),
  on(ForumActions.loadMoreCommentsSuccess, (state, { id, comments, offset }) =>
    state.activePost?.id !== id
      ? state
      : {
          ...state,
          commentsLoading: false,
          commentsOffset: offset + comments.length,
          moreComments: comments.length === 50,
          activePost: {
            ...state.activePost,
            comments: [
              ...state.activePost.comments,
              ...comments.filter((c) => !state.activePost!.comments.some((old) => old.id === c.id)),
            ],
          },
        },
  ),
  on(ForumActions.loadMoreCommentsFailure, (state, { id, error }) =>
    state.activePost?.id !== id ? state : { ...state, commentsLoading: false, error },
  ),
  on(ForumActions.publishDeck, (state) => ({ ...state, publishLoading: true, error: null })),
  on(ForumActions.publishDeckSuccess, (state, { post }) => ({
    ...state,
    publishLoading: false,
    posts: state.posts.some((p) => p.id === post.id)
      ? state.posts.map((p) => (p.id === post.id ? post : p))
      : [post, ...state.posts],
  })),
  on(ForumActions.publishDeckFailure, (state, { error }) => ({
    ...state,
    publishLoading: false,
    error,
  })),

  on(ForumActions.deletePostSuccess, (state, { id }) => ({
    ...state,
    posts: state.posts.filter((p) => p.id !== id),
    activePost: state.activePost?.id === id ? null : state.activePost,
  })),

  on(ForumActions.addCommentSuccess, (state, { comment, postId }) => {
    if (!state.activePost || state.activePost.id !== postId) return state;
    return {
      ...state,
      activePost: {
        ...state.activePost,
        comments: [...state.activePost.comments, comment],
      },
    };
  }),

  on(ForumActions.updateCommentSuccess, (state, { comment, postId }) => {
    if (!state.activePost || state.activePost.id !== postId) return state;
    return {
      ...state,
      activePost: {
        ...state.activePost,
        comments: state.activePost.comments.map((c) => (c.id === comment.id ? comment : c)),
      },
    };
  }),

  on(
    ForumActions.deleteCommentSuccess,
    ForumActions.commentHidden,
    (state, { commentId, postId }) => {
      if (!state.activePost || state.activePost.id !== postId) return state;
      return {
        ...state,
        activePost: {
          ...state.activePost,
          comments: state.activePost.comments.filter((c) => c.id !== commentId),
        },
      };
    },
  ),
  // Filtered in place rather than read again: a reload clears the page, which takes the
  // reader's scroll position and keyboard focus with it.
  on(ForumActions.commentAuthorBlocked, (state, { postId, username }) => {
    if (!state.activePost || state.activePost.id !== postId) return state;
    return {
      ...state,
      activePost: {
        ...state.activePost,
        comments: state.activePost.comments.filter((c) => c.authorUsername !== username),
      },
    };
  }),
);
