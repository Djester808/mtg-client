/** The drawn dialog on top: a closed panel may stay in the page with `aria-modal` on it. */
function openDialog(document: Document): Element | undefined {
  return Array.from(document.querySelectorAll('[aria-modal="true"]'))
    .filter((el) => el.getClientRects().length > 0)
    .at(-1);
}

/** The Undo banner the reader can reach, if one is up: none behind an open dialog. */
export function undoBanner(document: Document): DOMRect | undefined {
  if (openDialog(document)) return undefined;
  return document.querySelector('.collection-undo-banner')?.getBoundingClientRect();
}

/** Where a title's words are drawn: its block runs on across the page past them. */
function words(title: Element): DOMRect[] {
  const range = title.ownerDocument.createRange();
  range.selectNodeContents(title);
  return Array.from(range.getClientRects());
}

/**
 * What a toast must not sit on (MtgEngine#1066), with its weight: the field being typed in, the
 * one last typed in (its button has focus by the time a failure arrives), the undo banner, which
 * runs out, the page title's words and a comment box. The part of the screen a keyboard covers
 * counts as much as the field in use.
 */
export function toastObstacles(
  document: Document,
  lastField: HTMLElement | null,
): [DOMRect, number][] {
  // Behind an open dialog the page is out of reach, so only what the dialog holds counts.
  const dialog = openDialog(document);
  const found = Array.from(
    (dialog ?? document).querySelectorAll('textarea'),
    (el): [Element, number] => [el, 2],
  );
  if (lastField?.isConnected) found.push([lastField, 3]);
  if (isField(document.activeElement)) found.push([document.activeElement, 4]);
  const rects = found.map(([el, weight]): [DOMRect, number] => [
    el.getBoundingClientRect(),
    weight,
  ]);
  if (!dialog) {
    for (const title of Array.from(document.querySelectorAll('main h1')))
      rects.push(...words(title).map((rect): [DOMRect, number] => [rect, 2]));
  }
  const banner = undoBanner(document);
  if (banner) rects.push([banner, 5]);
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
