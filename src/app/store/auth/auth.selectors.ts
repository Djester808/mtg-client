import { createFeatureSelector, createSelector } from '@ngrx/store';
import { AuthState } from './auth.reducer';

const selectAuthState = createFeatureSelector<AuthState>('auth');

export const selectUsername = createSelector(selectAuthState, (s) => s.username);
/** The session the app is signed in as. The interceptor signs every request with it. */
export const selectToken = createSelector(selectAuthState, (s) => s.token);
export const selectIsLoggedIn = createSelector(selectToken, (token) => !!token);
export const selectAuthLoading = createSelector(selectAuthState, (s) => s.loading);
export const selectAuthError = createSelector(selectAuthState, (s) => s.error);
