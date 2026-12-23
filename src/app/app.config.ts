import { REMOVE_STYLES_ON_COMPONENT_DESTROY } from '@angular/platform-browser';
import { ApplicationConfig, APP_INITIALIZER, ErrorHandler, isDevMode } from '@angular/core';
import { provideRouter, RouteReuseStrategy, TitleStrategy } from '@angular/router';
import { DetailRouteReuseStrategy } from './shared/detail-route-reuse.strategy';
import { AppTitleStrategy } from './shared/app-title.strategy';
import { GlobalErrorHandler } from './shared/global-error.handler';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideAnimations } from '@angular/platform-browser/animations';
import { provideStore, Store } from '@ngrx/store';
import { provideEffects } from '@ngrx/effects';
import { provideStoreDevtools } from '@ngrx/store-devtools';
import { routes } from './app.routes';
import { appReducers, appMetaReducers } from './store';
import { CollectionEffects } from './store/collection/collection.effects';
import { AuthEffects } from './store/auth/auth.effects';
import { DeckEffects } from './store/deck/deck.effects';
import { ForumEffects } from './store/forum/forum.effects';
import { authInterceptor } from './interceptors/auth.interceptor';
import { offlineReadInterceptor } from './interceptors/offline-read.interceptor';
import { serverReachInterceptor } from './interceptors/server-reach.interceptor';
import { AuthActions } from './store/auth/auth.actions';
import { KeywordLinkService } from './services/keyword-link.service';

function restoreSession(store: Store) {
  return () => store.dispatch(AuthActions.restoreSession());
}

/**
 * `OracleSymbolsPipe` is pure and synchronous, so the keyword terms have to be in place
 * before the first card renders or its text stays unlinked until something else changes
 * its input. The request is ~10 KB of static data and the service swallows its own
 * failures, so a slow or missing API delays boot briefly and then renders plain text
 * rather than blocking the app.
 */
export function loadKeywordLinks(keywords: KeywordLinkService) {
  return () => keywords.load();
}

export const appConfig: ApplicationConfig = {
  providers: [
    // Exit copies still need the last instance's styles in their original cascade order.
    { provide: REMOVE_STYLES_ON_COMPONENT_DESTROY, useValue: false },
    provideRouter(routes),
    { provide: RouteReuseStrategy, useClass: DetailRouteReuseStrategy },
    { provide: TitleStrategy, useClass: AppTitleStrategy },
    { provide: ErrorHandler, useClass: GlobalErrorHandler },
    // Order matters: the reach check must see the network's answer, before offline-read can
    // stand a saved copy in for it.
    provideHttpClient(
      withFetch(),
      withInterceptors([offlineReadInterceptor, serverReachInterceptor, authInterceptor]),
    ),
    provideAnimations(),
    provideStore(appReducers, { metaReducers: appMetaReducers }),
    provideEffects([CollectionEffects, AuthEffects, DeckEffects, ForumEffects]),
    // Dev builds only: devtools keeps 50 deep state snapshots and re-enters the
    // zone per message — none of which belongs in production.
    ...(isDevMode()
      ? [
          provideStoreDevtools({
            maxAge: 50,
            logOnly: false,
            connectInZone: true,
          }),
        ]
      : []),
    {
      provide: APP_INITIALIZER,
      useFactory: restoreSession,
      deps: [Store],
      multi: true,
    },
    {
      provide: APP_INITIALIZER,
      useFactory: loadKeywordLinks,
      deps: [KeywordLinkService],
      multi: true,
    },
  ],
};
