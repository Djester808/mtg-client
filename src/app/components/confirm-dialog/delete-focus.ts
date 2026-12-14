/**
 * Where focus goes around a list tile's delete confirmation. The collection and deck lists
 * share the same markup for this: a tile menu inside an actions block with a `.menu-btn`
 * trigger, and a `.list-header` with a `.create-btn`.
 */

/**
 * Focuses the menu button of the tile whose menu item raised `event`. The menu item itself
 * goes away when the menu closes, and the dialog hands focus back to whatever was focused
 * when it opened, so it has to be a control that will still be there.
 */
export function focusTileMenuButton(event: Event, actionsSelector: string): void {
  (event.currentTarget as HTMLElement | null)
    ?.closest(actionsSelector)
    ?.querySelector<HTMLElement>('.menu-btn')
    ?.focus({ preventScroll: true });
}

/**
 * After a confirmed delete the tile goes away and focus would drop to <body>; the list
 * header's create button stays. It may be scrolled out of view, so let focus scroll to it.
 */
export function focusListCreateButton(host: HTMLElement): void {
  host.querySelector<HTMLElement>('.list-header .create-btn')?.focus();
}
