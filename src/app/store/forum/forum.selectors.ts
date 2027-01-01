import { createSelector } from '@ngrx/store';
import { AppState } from '..';
import { ForumState } from './forum.reducer';

const selectForumState = (state: AppState) => state.forum as ForumState;

export const selectForumPosts = createSelector(selectForumState, (s) => s.posts);
export const selectActiveForumPost = createSelector(selectForumState, (s) => s.activePost);
export const selectForumLoading = createSelector(selectForumState, (s) => s.loading);
export const selectForumPostLoading = createSelector(selectForumState, (s) => s.postLoading);
export const selectForumPublishing = createSelector(selectForumState, (s) => s.publishing);
export const selectPostFailure = createSelector(selectForumState, (s) => s.postFailure);
export const selectPostsFailure = createSelector(selectForumState, (s) => s.postsFailure);
export const selectForumError = createSelector(selectForumState, (s) => s.error);
export const selectCommentsSignIn = createSelector(selectForumState, (s) => !!s.commentsSignIn);

export const selectForumPagination = createSelector(selectForumState, (s) => ({
  offset: s.postsOffset,
  more: s.morePosts,
}));
/** What is on its way to the server: post ids for new comments, comment ids for edits. */
export const selectForumSending = createSelector(selectForumState, (s) => ({
  comments: s.commentsSending ?? [],
  edits: s.editsSending ?? [],
}));
export const selectForumCommentPagination = createSelector(selectForumState, (s) => ({
  offset: s.commentsOffset,
  more: s.moreComments,
  loading: s.commentsLoading,
}));
