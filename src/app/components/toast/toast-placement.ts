/**
 * What a toast must not sit on (MtgEngine#1066), heaviest first: the field being typed in, the
 * one last typed in (its button has focus by the time a failure arrives), the page title, a
 * comment box and the undo banner. The part of the screen a keyboard covers counts as much as
 * the field.
 */
export function toastObstacles(
  document: Document,
  lastField: HTMLElement | null,
): [DOMRect, number][] {
  // Behind an open dialog the page is out of reach, so only what the dialog holds counts.
  const dialog = Array.from(document.querySelectorAll('[aria-modal="true"]')).at(-1);
  const page = dialog
    ? dialog.querySelectorAll('textarea')
    : document.querySelectorAll('main h1, textarea, .collection-undo-banner');
  const found = Array.from(page, (el): [Element, number] => [el, 2]);
  if (lastField?.isConnected) found.push([lastField, 3]);
  if (isField(document.activeElement)) found.push([document.activeElement, 4]);
  const rects = found.map(([el, weight]): [DOMRect, number] => [
    el.getBoundingClientRect(),
    weight,
  ]);
  const view = document.defaultView!;
  const seen = view.visualViewport?.height ?? view.innerHeight;
  rects.push([new DOMRect(0, seen, view.innerWidth, view.innerHeight - seen), 4]);
  return rects;
}

/** The area of each obstacle under `box`, weighted. */
export function covered(box: DOMRect, obstacles: [DOMRect, number][]): number {
  return obstacles.reduce((sum, [rect, weight]) => {
    const across = Math.min(box.right, rect.right) - Math.max(box.left, rect.left);
    const down = Math.min(box.bottom, rect.bottom) - Math.max(box.top, rect.top);
    return across > 0 && down > 0 ? sum + across * down * weight : sum;
  }, 0);
}

/** A control the reader types or picks a value in. */
export function isField(el: EventTarget | null): el is HTMLElement {
  return (
    el instanceof HTMLElement &&
    el.matches(
      'input:not([type=checkbox], [type=radio], [type=button], [type=submit]), textarea, select, [contenteditable]',
    )
  );
}
