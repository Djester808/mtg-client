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
