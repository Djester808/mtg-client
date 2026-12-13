import { Routes } from '@angular/router';
import { authGuard } from './guards/auth.guard';

// Every route is lazy (loadComponent) so the initial bundle carries only the
// shell. Home stays eager-ish in practice — the router fetches it immediately on
// '/' — but heavyweight pages like deck-detail no longer ship to visitors who
// never open them.
export const routes: Routes = [
  {
    path: 'account/sharing',
    canActivate: [authGuard],
    data: { owner: true },
    loadComponent: () =>
      import('./community/public-collection/public-collection.component').then(
        (m) => m.PublicCollectionComponent,
      ),
  },
  {
    path: 'u/:username/collection',
    loadComponent: () =>
      import('./community/public-collection/public-collection.component').then(
        (m) => m.PublicCollectionComponent,
      ),
  },
  { path: 'explore', redirectTo: '/community/explore', pathMatch: 'full' },
  {
    path: 'explore/commanders/:id/average',
    data: { kind: 'average' },
    loadComponent: () => import('./explore/explore.component').then((m) => m.ExploreComponent),
  },
  {
    path: 'explore/commanders/:id',
    data: { kind: 'commander' },
    loadComponent: () => import('./explore/explore.component').then((m) => m.ExploreComponent),
  },
  {
    path: 'explore/cards/:id',
    data: { kind: 'card' },
    loadComponent: () => import('./explore/explore.component').then((m) => m.ExploreComponent),
  },
  {
    path: 'settings',
    loadComponent: () => import('./settings/settings.component').then((m) => m.SettingsComponent),
  },
  {
    path: 'recover-account',
    loadComponent: () =>
      import('./account/account-recovery.component').then((m) => m.AccountRecoveryComponent),
  },
  {
    path: 'account/security',
    loadComponent: () =>
      import('./account/account-security.component').then((m) => m.AccountSecurityComponent),
    canActivate: [authGuard],
  },
  {
    path: '',
    loadComponent: () => import('./home/home.component').then((m) => m.HomeComponent),
    pathMatch: 'full',
  },
  {
    path: 'login',
    loadComponent: () => import('./auth/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'register',
    loadComponent: () =>
      import('./auth/register/register.component').then((m) => m.RegisterComponent),
  },
  {
    path: 'kb',
    loadComponent: () => import('./kb/kb.component').then((m) => m.KbComponent),
  },
  // Tools: things for the table rather than the deck list. No guard — the life counter is
  // useful to four people around a kitchen table with nobody signed in, and asking for an
  // account first would be asking for one to do arithmetic.
  {
    path: 'tools',
    loadComponent: () =>
      import('./tools/tools-hub/tools-hub.component').then((m) => m.ToolsHubComponent),
    pathMatch: 'full',
  },
  {
    path: 'tools/life-counter',
    loadComponent: () =>
      import('./tools/life-counter/life-counter.component').then((m) => m.LifeCounterComponent),
  },
  {
    path: 'collection',
    loadComponent: () =>
      import('./collection/collection-list/collection-list.component').then(
        (m) => m.CollectionListComponent,
      ),
    canActivate: [authGuard],
  },
  {
    path: 'collection/:id',
    loadComponent: () =>
      import('./collection/collection-detail/collection-detail.component').then(
        (m) => m.CollectionDetailComponent,
      ),
    canActivate: [authGuard],
  },
  {
    path: 'deck',
    loadComponent: () =>
      import('./deck/deck-list/deck-list.component').then((m) => m.DeckListComponent),
    canActivate: [authGuard],
  },
  // Must precede 'deck/:id', or /deck/build is read as a deck whose id is "build".
  {
    path: 'deck/build',
    loadComponent: () =>
      import('./deck/ai-deck-builder/ai-deck-builder.component').then(
        (m) => m.AiDeckBuilderComponent,
      ),
    canActivate: [authGuard],
  },
  {
    path: 'deck/:id',
    loadComponent: () =>
      import('./deck/deck-detail/deck-detail.component').then((m) => m.DeckDetailComponent),
    canActivate: [authGuard],
  },
  // Community hub: Forum + Commanders + Players tabs
  {
    path: 'community',
    loadComponent: () =>
      import('./community/community.component').then((m) => m.CommunityComponent),
    children: [
      { path: '', redirectTo: 'forum', pathMatch: 'full' },
      {
        path: 'explore',
        loadComponent: () => import('./explore/explore.component').then((m) => m.ExploreComponent),
      },
      {
        path: 'forum',
        loadComponent: () =>
          import('./forum/forum-list/forum-list.component').then((m) => m.ForumListComponent),
      },
      {
        path: 'commanders',
        loadComponent: () =>
          import('./commanders/commander-list/commander-list.component').then(
            (m) => m.CommanderListComponent,
          ),
      },
      {
        path: 'players',
        loadComponent: () =>
          import('./community/players-list/players-list.component').then(
            (m) => m.PlayersListComponent,
          ),
      },
    ],
  },
  // Legacy redirects so old direct links still work
  { path: 'forum', redirectTo: '/community/forum', pathMatch: 'full' },
  { path: 'commanders', redirectTo: '/community/commanders', pathMatch: 'full' },
  // Detail pages stay at their own top-level routes
  {
    path: 'forum/:id',
    loadComponent: () =>
      import('./forum/forum-detail/forum-detail.component').then((m) => m.ForumDetailComponent),
  },
  {
    path: 'commanders/:oracleId',
    loadComponent: () =>
      import('./commanders/commander-detail/commander-detail.component').then(
        (m) => m.CommanderDetailComponent,
      ),
  },
  // The account page: the signed-in user's own profile. The navbar has linked here since
  // it was written; until now there was no route behind it, so the item did nothing.
  {
    path: 'account',
    loadComponent: () =>
      import('./profile/profile-edit/profile-edit.component').then((m) => m.ProfileEditComponent),
    canActivate: [authGuard],
  },
  {
    path: 'u/:username',
    loadComponent: () =>
      import('./community/user-profile/user-profile.component').then((m) => m.UserProfileComponent),
  },
];
