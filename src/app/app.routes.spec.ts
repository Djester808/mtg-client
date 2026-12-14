import { Route } from '@angular/router';
import { routes } from './app.routes';
import { FILLS_VIEWPORT } from './shared/fills-viewport';

/** Every route that renders something, at any depth, with the path it is reached by. */
function pages(list: Route[], parent = ''): { path: string; route: Route }[] {
  return list.flatMap((route) => {
    const path = [parent, route.path].filter(Boolean).join('/');
    const self = route.loadComponent || route.component ? [{ path, route }] : [];
    return [...self, ...pages(route.children ?? [], path)];
  });
}

describe('app routes', () => {
  it('names every page it renders, so no tab or screen reader is left with a bare "Compleat"', () => {
    // A layout route whose children each carry their own title does not need one: the
    // deepest titled route wins.
    const untitled = pages(routes)
      .filter(({ route }) => !route.title && !route.children?.length)
      .map(({ path }) => path || '(home)');

    expect(untitled).withContext('routes with no title').toEqual([]);
  });

  it('marks the pages sized to the viewport, so shell prompts do not push their bottom edge off screen', () => {
    const marked = pages(routes)
      .filter(({ route }) => route.data?.[FILLS_VIEWPORT] === true)
      .map(({ path }) => path);

    expect(marked).toEqual([
      '',
      'login',
      'register',
      'tools/life-counter',
      'collection',
      'collection/:id',
      'deck',
      'deck/:id',
    ]);
  });

  it('ends with a wildcard that shows the not-found page instead of an empty shell', async () => {
    const last = routes[routes.length - 1];

    expect(last.path).toBe('**');
    const component = await (last.loadComponent as () => Promise<unknown>)();
    expect((component as { name: string }).name).toBe('NotFoundComponent');
    expect(last.title).toBe('Page not found');
  });
});
