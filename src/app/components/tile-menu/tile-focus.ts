/**
 * Where focus goes when a list tile's inline rename ends (MtgEngine#331). The rename field
 * replaces the tile's name and takes focus; once it is gone, focus would drop to <body>.
 * The tile's ⋮ button is the control the rename was started from, and the shared tile menu
 * (see `TileMenuComponent`) gives focus back to the same button, so the rename ends there too.
 *
 * The tile is found again by its id, after the list has rendered, rather than by the element
 * that was focused: a rename saved to the store can re-render the tile or move it in the list,
 * and the old button is gone by then.
 */
export function focusTileMenuButton(host: HTMLElement, idAttribute: string, id: string): void {
  host
    .querySelector<HTMLElement>(`[${idAttribute}="${CSS.escape(id)}"] .menu-btn`)
    ?.focus({ preventScroll: true });
}
