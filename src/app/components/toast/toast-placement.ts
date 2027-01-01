import { navBarBottom } from '../../shared/shell-metrics';

/**
 * The drawn dialog on top: a closed panel may stay in the page with `aria-modal` on it. A sheet
 * that fills the width counts too, as the View panel does on a phone (MtgEngine#1078).
 */
function openDialog(document: Document): Element | undefined {
  const width = document.documentElement.clientWidth;
  return Array.from(document.querySelectorAll('[aria-modal="true"], [role="dialog"]:popover-open'))
    .filter(
      (el) =>
        el.getClientRects().length > 0 &&
        (el.getAttribute('aria-modal') === 'true' ||
          el.getBoundingClientRect().width >= width * 0.9),
    )
    .at(-1);
}

/**
 * The open window asks for a small stack: it leaves so little of the screen that the toast's
 * usual padding and 280 px line would put it on a button (MtgEngine#1207).
 */
export function asksRoom(document: Document): boolean {
  return !!openDialog(document)?.hasAttribute('data-toast-room');
}

/** A sheet's title and its Done or Close, which a toast must leave in reach (MtgEngine#1078). */
function heads(document: Document): DOMRect[] {
  const dialog = openDialog(document);
  if (!dialog) return [];
  const tallest = document.defaultView!.innerHeight / 3;
  return Array.from(
    dialog.querySelectorAll('header, [class*="-header"], h2, [aria-label^="Close"]'),
    (el) => el.getBoundingClientRect(),
  ).filter((box) => box.height > 0 && box.height <= tallest);
}

const ROWS = 'footer, [class*="-actions"], [class*="-footer"]';
const FIELD_WEIGHT = 6;
// Outweighs a sheet's whole head: a small button loses on area to a large title otherwise.
const KEEP_WEIGHT = 100;
// A list box's first lines (its first 96 visible px), where reading and typing start, weigh
// more than the rest of it and less than a control. A place is ranked by covered area times
// weight, so this is a preference, not a rule: a tall message can still lie on a field when
// that costs less than the list, as on Import Deck's optional name at 320 x 568 and 200% text
// (MtgEngine#1104).
const LIST_HEAD = 96;
const LIST_HEAD_WEIGHT = 3;
const LIST_FOOT_WEIGHT = 2;
const CONTROLS = 'button, input, select, label:has(input[type="file"]), [role="combobox"]';
const ACTIONS = `:is(${ROWS}) button`;

/**
 * The part of `el` that is drawn: what its window has scrolled out of sight cannot be covered,
 * and counting it moved the toast onto a button that is in sight (MtgEngine#1078). A fixed box
 * or a popover is not clipped by what holds it, so the walk ends there.
 */
function drawn(el: Element): DOMRect {
  let { top, bottom } = el.getBoundingClientRect();
  const { left, width } = el.getBoundingClientRect();
  for (let at = el; at.parentElement; at = at.parentElement) {
    if (getComputedStyle(at).position === 'fixed') break;
    if (getComputedStyle(at.parentElement).overflowY === 'visible') continue;
    const clip = at.parentElement.getBoundingClientRect();
    [top, bottom] = [Math.max(top, clip.top), Math.min(bottom, clip.bottom)];
  }
  return new DOMRect(left, top, width, Math.max(0, bottom - top));
}

/**
 * A window's or sheet's action row, buttons and fields. A toast may lie on its plain text, not
 * on these (MtgEngine#1078). A row's padding weighs least, so it goes before a field does; its
 * buttons weigh most, as they finish the window. A box of half the screen or more is a
 * wrapper, not a row. The buttons and the count inside a `data-toast-keep` box are what the
 * window is open for (a counter): the toast takes the window's title before them
 * (MtgEngine#1112). The bulk edit window keeps the toast off its Remove button the same way
 * (MtgEngine#1207). Their drawn boxes are measured, so no font or wrap moves them under it.
 */
function controls(document: Document): [DOMRect, number][] {
  const dialog = openDialog(document);
  if (!dialog) return [];
  const tallest = document.defaultView!.innerHeight / 2;
  const boxes = (selector: string, weight: number) =>
    Array.from(dialog.querySelectorAll(selector))
      .filter((el) => !el.closest('.toast-layer'))
      .map((el): [DOMRect, number] => [drawn(el), weight])
      .filter(([box]) => box.height > 0 && box.height < tallest);
  return [
    ...boxes(ROWS, 1),
    ...boxes(CONTROLS, FIELD_WEIGHT),
    ...boxes(ACTIONS, 6),
    ...boxes('[data-toast-keep] :is(button, .fc-num)', KEEP_WEIGHT),
  ];
}

/**
 * Where to start looking for a free place when both edges cover something: under the open
 * dialog's head, or under the bar when it has none at the top. Undefined with no dialog open.
 */
export function underHead(document: Document): number | undefined {
  if (!openDialog(document)) return undefined;
  const top = document.defaultView!.innerHeight / 3;
  const ends = heads(document)
    .filter((box) => box.top < top)
    .map((box) => box.bottom);
  return Math.max(navBarBottom(document), ...ends) + 8;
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
 * runs out, the page title's words and a comment or list box. The part of the screen a keyboard
 * covers counts as much as the field in use.
 */
export function toastObstacles(
  document: Document,
  lastField: HTMLElement | null,
): [DOMRect, number][] {
  // Behind an open dialog the page is out of reach, so only what the dialog holds counts.
  const dialog = openDialog(document);
  const found: [Element, number][] = [];
  if (lastField?.isConnected) found.push([lastField, 3]);
  if (isField(document.activeElement)) found.push([document.activeElement, 4]);
  const rects = found.map(([el, weight]): [DOMRect, number] => [drawn(el), weight]);
  for (const list of Array.from((dialog ?? document).querySelectorAll('textarea'))) {
    const box = drawn(list);
    const head = new DOMRect(box.x, box.y, box.width, Math.min(LIST_HEAD, box.height));
    rects.push([box, LIST_FOOT_WEIGHT], [head, LIST_HEAD_WEIGHT - LIST_FOOT_WEIGHT]);
  }
  if (!dialog) {
    for (const title of Array.from(document.querySelectorAll('main h1')))
      rects.push(...words(title).map((rect): [DOMRect, number] => [rect, 2]));
  }
  rects.push(...heads(document).map((rect): [DOMRect, number] => [rect, 6]));
  rects.push(...controls(document));
  const banner = undoBanner(document);
  if (banner) rects.push([banner, 5]);
  const view = document.defaultView!;
  const seen = view.visualViewport?.height ?? view.innerHeight;
  rects.push([new DOMRect(0, seen, view.innerWidth, view.innerHeight - seen), 4]);
  return rects;
}

/**
 * The area of each obstacle under `box` shifted vertically by `dy`, weighted. A control kept in
 * sight is lost to any touch, so a touch costs its whole box on top: by area alone a third of a
 * pixel of a count was cheaper than two more of the sheet's title (MtgEngine#1140).
 */
export function covered(box: DOMRect, obstacles: [DOMRect, number][], dy = 0): number {
  return obstacles.reduce((sum, [rect, weight]) => {
    const across = Math.min(box.right, rect.right) - Math.max(box.left, rect.left);
    const down = Math.min(box.bottom + dy, rect.bottom) - Math.max(box.top + dy, rect.top);
    if (across <= 0 || down <= 0) return sum;
    const lost = weight === KEEP_WEIGHT ? rect.width * rect.height : 0;
    return sum + (across * down + lost) * weight;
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
