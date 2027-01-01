import { Observable, of, timer } from 'rxjs';
import { catchError, filter, map, startWith, switchMap, withLatestFrom } from 'rxjs/operators';
import { ExploreEntry } from '../services/explore-api.service';
import { afterSearchPause, loadFailure, SIGN_IN_SEARCH } from '../utils/http-error.utils';
import { placeMenu } from '../shared/menu-placement';
import { navBarBottom, safeAreaBox } from '../shared/shell-metrics';

/** Fits the suggestion list under its field, or above it, clear of the bars. */
export function placeSuggestions(menu: HTMLElement): void {
  const field = menu.parentElement!.querySelector('input')!;
  const safe = safeAreaBox(document);
  safe.top = Math.max(
    safe.top,
    navBarBottom(document),
    document.querySelector('.community-tabs')?.getBoundingClientRect().bottom ?? 0,
  );
  const at = placeMenu(
    field.getBoundingClientRect(),
    { width: menu.offsetWidth, height: menu.offsetHeight },
    safe,
    { gap: 6 },
  );
  if (at.bottom !== null) {
    menu.style.top = 'auto';
    menu.style.bottom = menu.parentElement!.getBoundingClientRect().bottom - at.bottom + 'px';
  }
  menu.style.maxHeight = at.maxHeight + 'px';
}

/** Arrow keys walk the suggestions; above the first one is the field. */
export function moveThroughSuggestions(event: Event, step: number): void {
  const wrap = event.currentTarget as HTMLElement;
  const links = Array.from(wrap.querySelectorAll('a'));
  if (!links.length) return;
  event.preventDefault();
  const current = links.indexOf(event.target as HTMLAnchorElement);
  const target = links[current + step] ?? wrap.querySelector('input')!;
  target.focus({ preventScroll: true });
  if (target instanceof HTMLAnchorElement) target.scrollIntoView({ block: 'nearest' });
}

/** The suggestions for what is being typed. `closed` drops the ones still on their way. */
export function suggestionRows(
  typed: Observable<string>,
  closed: Observable<void>,
  search: (words: string) => Observable<ExploreEntry[]>,
  refuse: (message: string) => void,
): Observable<ExploreEntry[]> {
  return typed.pipe(
    switchMap((q) =>
      q.trim().length < 2
        ? of([])
        : timer(200).pipe(
            switchMap(() => search(q.trim())),
            afterSearchPause(),
            catchError((err) => {
              const failure = loadFailure(err, 'search');
              if (!failure.refused && failure.message !== SIGN_IN_SEARCH) return of([]);
              refuse(failure.message);
              // The older suggestions do not answer these words.
              return of([]);
            }),
            // A closed list stays closed; a refusal of its words is still said.
            withLatestFrom(
              closed.pipe(
                map(() => true),
                startWith(false),
              ),
            ),
            filter(([, gone]) => !gone),
            map(([rows]) => rows),
          ),
    ),
  );
}
