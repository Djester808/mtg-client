/**
 * The twelve routes the suite photographs. `ready` names an element that only exists once
 * the page's data has arrived (the same selectors e2e/shoot.js waits on, where it has
 * one), so a route is never photographed as its own loading state.
 */
export interface SnapshotRoute {
  id: string;
  path: string;
  ready: string;
  signedIn?: boolean;
}

export const ROUTES: SnapshotRoute[] = [
  { id: 'home', path: '/', ready: 'app-home' },
  { id: 'login', path: '/login', ready: 'app-login .remember-choice' },
  { id: 'register', path: '/register', ready: 'app-register .auth-terms' },
  { id: 'settings', path: '/settings', ready: 'app-account-nav' },
  { id: 'kb', path: '/kb', ready: 'app-kb .sidebar-item' },
  {
    id: 'forum',
    path: '/community/forum',
    ready: 'app-forum-list .post-card, app-forum-list .post-row',
  },
  { id: 'commanders', path: '/community/commanders', ready: '.commander-card' },
  { id: 'players', path: '/community/players', ready: '.pl-card' },
  { id: 'tools', path: '/tools', ready: '.tool-card' },
  { id: 'life-counter', path: '/tools/life-counter', ready: '.setup' },
  { id: 'collection', path: '/collection', ready: '.collection-card', signedIn: true },
  { id: 'deck', path: '/deck', ready: '.deck-card', signedIn: true },
];
