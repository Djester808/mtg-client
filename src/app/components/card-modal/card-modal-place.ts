/**
 * Holds the reader's place across a rotation. Call it on the window's resize, which precedes
 * the media query change: it takes the focused copy control before projection moves it. Call
 * the result once the new layout is drawn: the control gets its focus back, else the tab being
 * read (`reading`) comes into view.
 */
export function placeKeeper(host: HTMLElement): (reading: boolean) => void {
  const active = host.ownerDocument.activeElement as HTMLElement | null;
  const copy = active?.closest('[extra], [extra-top]') && host.contains(active) ? active : null;
  return (reading) => {
    // mutation-gate equivalent `false`: nothing in a detached host is connected or can scroll.
    if (!host.isConnected) return;
    if (copy?.isConnected) {
      copy.focus({ preventScroll: true });
      scrollWithin(host, copy, 'nearest');
    } else if (reading) {
      const tab = host.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (tab) scrollWithin(host, tab, 'center');
    }
  };
}

/**
 * Brings `el` into view in its own scroller only. `scrollIntoView` scrolls every ancestor,
 * the clipped window included, which a finger cannot scroll back.
 */
function scrollWithin(host: HTMLElement, el: HTMLElement, block: 'center' | 'nearest'): void {
  let box = el.parentElement;
  while (box && box !== host && !isScroller(box)) box = box.parentElement;
  if (!box || box === host) return;
  const view = box.getBoundingClientRect();
  const item = el.getBoundingClientRect();
  const top = view.top + (parseFloat(getComputedStyle(box).scrollPaddingTop) || 0);
  if (block === 'center') box.scrollTop += (item.top + item.bottom - top - view.bottom) / 2;
  else if (item.top < top) box.scrollTop += item.top - top;
  else if (item.bottom > view.bottom) box.scrollTop += item.bottom - view.bottom;
}

/** The columns and the window scroll; the tab strip pans sideways and is not one of them. */
function isScroller(el: HTMLElement): boolean {
  if (!el.matches('.modal-info-col, .modal-body, .card-modal')) return false;
  return ['auto', 'scroll'].includes(getComputedStyle(el).overflowY);
}
