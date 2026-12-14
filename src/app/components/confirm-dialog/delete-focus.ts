/**
 * Where focus goes after a list tile's delete is confirmed. The collection and deck lists
 * share the same markup for this: a `.list-header` with a `.create-btn`. (Before the dialog
 * opens, the shared tile menu has already given focus back to the tile's menu button.)
 */

/**
 * After a confirmed delete the tile goes away and focus would drop to <body>; the list
 * header's create button stays. It may be scrolled out of view, so let focus scroll to it.
 */
export function focusListCreateButton(host: HTMLElement): void {
  host.querySelector<HTMLElement>('.list-header .create-btn')?.focus();
}
