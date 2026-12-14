import { ActivatedRouteSnapshot } from '@angular/router';

/**
 * Route data key for a page that sizes itself to the viewport: its host is `height: 100%` of
 * the shell's scroll area and it scrolls inside its own panes (card search on Home, the life
 * counter's table, the collection and deck workspaces). Anything the shell puts above such a
 * page pushes its bottom edge off screen, so shell prompts stay away from it. See "Pages
 * that fill the viewport" in CLAUDE.md.
 */
export const FILLS_VIEWPORT = 'fillsViewport';

/** Whether the deepest active route is marked {@link FILLS_VIEWPORT}. */
export function fillsViewport(root: ActivatedRouteSnapshot): boolean {
  let route = root;
  while (route.firstChild) route = route.firstChild;
  return route.data[FILLS_VIEWPORT] === true;
}
