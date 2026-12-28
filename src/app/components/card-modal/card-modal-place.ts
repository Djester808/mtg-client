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
    if (!host.isConnected) return;
    if (copy?.isConnected) {
      copy.focus({ preventScroll: true });
      copy.scrollIntoView({ block: 'nearest' });
    } else if (reading) {
      host.querySelector('[role="tab"][aria-selected="true"]')?.scrollIntoView({ block: 'center' });
    }
  };
}
