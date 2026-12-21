/**
 * How far `el` runs past the room there is on its right: the page's width, less what `from` or
 * an ancestor of it clips. 0 when it fits. What a tile draws wider than itself (the count
 * tab's tip, the finish bar) moves back by this in the grid's last column.
 */
export function overRight(el: Element, from: Element | null): number {
  let right = document.documentElement.clientWidth;
  for (let e = from; e; e = e.parentElement) {
    if (getComputedStyle(e).overflowX !== 'visible')
      right = Math.min(right, e.getBoundingClientRect().right);
  }
  return Math.max(0, el.getBoundingClientRect().right - right);
}
