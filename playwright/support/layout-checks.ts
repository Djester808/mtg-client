import { expect, type Page } from '@playwright/test';

/**
 * Nothing may overflow the document (CLAUDE.md, "Mobile is the baseline"): the page never
 * scrolls sideways. `soft` records the failure and lets a sweep go on to the next width.
 *
 * Two scrollers count: the document, and the shell's `main.app-content`, which is what scrolls
 * every page here (the root is `overflow: hidden`, so a page that pans sideways moves
 * `.app-content`, not the document). Each is measured against its own clientWidth, not
 * innerWidth: on a touch project Chromium widens the layout viewport to the content, so a bare
 * page 5 px too wide reports an innerWidth 5 px wider and `scrollWidth - innerWidth` reads 0.
 */
export async function noHorizontalScroll(page: Page, where = '', soft = false): Promise<void> {
  const overflow = await page.evaluate(() =>
    Math.max(
      ...[document.documentElement, document.querySelector('main.app-content')]
        .filter((el): el is Element => el !== null)
        .map((el) => el.scrollWidth - el.clientWidth),
    ),
  );
  (soft ? expect.soft : expect)(
    overflow,
    `px the page scrolls sideways ${where}`,
  ).toBeLessThanOrEqual(0);
}

/**
 * Every control in `scope` whose label is cut or whose box leaves the screen, described for a
 * failure message. A control is cut when it, or anything inside it that clips (overflow other
 * than visible), is narrower than its own content. Controls inside a `skip` selector are not
 * measured (card tiles are content, a drawer parked off screen is closed). The probe of
 * mtg-client#193's header-controls-clipping spec, for any screen.
 */
function clippedControls(page: Page, scope: string, skip: string[] = []): Promise<string[]> {
  return page.evaluate(
    ([root, ignore]) => {
      const found: string[] = [];
      const controls = document.querySelectorAll<HTMLElement>(
        `${root} :is(button, a[href], [role="button"], [role="combobox"], select)`,
      );
      for (const el of Array.from(controls)) {
        if (ignore.some((sel) => el.closest(sel))) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const label = (el.getAttribute('aria-label') || el.textContent || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 30);
        if (r.left < 0 || r.right > window.innerWidth)
          found.push(
            `"${label}" box ${Math.round(r.left)}..${Math.round(r.right)} leaves the screen`,
          );
        for (const n of [el, ...Array.from(el.querySelectorAll<HTMLElement>('*'))]) {
          // Screen-reader names are deliberately clipped to one pixel.
          if (n.classList.contains('sr-only') && n.clientWidth <= 1 && n.clientHeight <= 1)
            continue;
          if (getComputedStyle(n).overflowX !== 'visible' && n.scrollWidth > n.clientWidth)
            found.push(
              `"${label}" ${n === el ? 'itself' : n.className} content ${n.scrollWidth} > box ${n.clientWidth}`,
            );
        }
      }
      return found;
    },
    [scope, skip] as const,
  );
}

/** No control in `scope` is cut or off screen; the message lists each one that is. */
export async function noClippedControls(
  page: Page,
  scope: string,
  options: { where?: string; skip?: string[] } = {},
): Promise<void> {
  expect(
    await clippedControls(page, scope, options.skip),
    `clipped controls ${options.where ?? ''}`,
  ).toEqual([]);
}

/** One drawn line of a text node: `node` numbers the node, so two lines of one node match. */
interface TextLine {
  node: number;
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** The whole line's height, before a clipping box cut it: the overlap threshold's measure. */
  height: number;
}

/** What the page reports: the cut text, and every drawn line for the overlap check. */
interface TextMeasure {
  cut: string[];
  lines: TextLine[];
}

/**
 * Every line of visible text in `scope`, measured as drawn (MtgEngine#604). Text is cut when a
 * line runs past the scope's box or the screen (a sheet clips it at its edge), when a box between
 * it and the scope clips it (an ellipsis, or `overflow: hidden` on a box narrower than its
 * content), or, for a one-line text field, when its value or placeholder is wider than the field.
 *
 * Not cut: an ellipsis the design allows, marked `data-may-truncate` on the clipping box or on a
 * box between it and the text (a name that has already wrapped as far as its box allows, as a
 * title-box name does, and is cut on its last line); visually hidden text (Tailwind's `sr-only`,
 * a 1 px box that clips it); a textarea, whose text wraps; and a checkbox, radio, range or other
 * field that draws no text. A `title` tooltip is no excuse: it cannot be read on touch, and an
 * ellipsis is the last resort (MtgEngine#687). The mark passes an ellipsis only: a box that cuts
 * text with no ellipsis is still cut, and the marked box itself must still fit inside every box
 * around it and the scope. A box that pans on purpose (a chip rail) clips what is
 * scrolled out of view: pass it in `skip`.
 */
function measureText(page: Page, scope: string, skip: string[] = []): Promise<TextMeasure> {
  return page.evaluate(
    ([root, ignore]) => {
      const host = document.querySelector<HTMLElement>(root)!;
      const box = host.getBoundingClientRect();
      const left = Math.max(box.left, 0);
      const right = Math.min(box.right, window.innerWidth);
      const cut = new Set<string>();
      const lines: TextLine[] = [];
      const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
      const short = (s: string) => squash(s).slice(0, 30);
      // A clipping box of 1 px or less hides its text from the eye and keeps it for a screen
      // reader (`sr-only`): nothing is drawn, so nothing is cut or overlapped.
      const srOnly = (el: Element) => {
        for (let a: Element | null = el; a; a = a.parentElement) {
          const r = a.getBoundingClientRect();
          if (getComputedStyle(a).overflowX !== 'visible' && r.width <= 1 && r.height <= 1)
            return true;
        }
        return false;
      };
      const shown = (el: Element) =>
        !ignore.some((sel) => el.closest(sel)) &&
        el.checkVisibility({ checkVisibilityCSS: true }) &&
        !srOnly(el);
      // `data-may-truncate` on the clipping box or on a box inside it that holds the text.
      const marked = (el: HTMLElement, clip: HTMLElement) => {
        for (let a: HTMLElement | null = el; a; a = a.parentElement) {
          if (a.hasAttribute('data-may-truncate')) return true;
          if (a === clip) return false;
        }
        return false;
      };
      // The innermost clipping box whose ellipsis the design allows (MtgEngine#687): it draws an
      // ellipsis and is marked. A `title` tooltip is no such mark.
      const allowedEllipsis = (el: HTMLElement, clips: HTMLElement[]) =>
        clips.find(
          (clip) => getComputedStyle(clip).textOverflow === 'ellipsis' && marked(el, clip),
        );
      /** A box's content area across, where a line it clips has to stay. */
      const innerOf = (a: HTMLElement) => {
        const from = a.getBoundingClientRect().left + a.clientLeft;
        return { from, to: from + a.clientWidth };
      };
      const outside = (r: { left: number; right: number }, from: number, to: number) =>
        r.left < from - 0.5 || r.right > to + 0.5;

      // The boxes between the text and the scope that clip what runs past them (an ellipsis is
      // only paint: the text's own box still runs on past the clipping box). A box clips a
      // positioned descendant only when it is that descendant's containing block or holds it:
      // text positioned out of a box (`absolute` past a static box, `fixed` past any box without
      // a transform, filter or containment) is drawn past its edge.
      const holdsFixed = (s: CSSStyleDeclaration) =>
        s.transform !== 'none' ||
        s.perspective !== 'none' ||
        s.filter !== 'none' ||
        s.backdropFilter !== 'none' ||
        s.containerType !== 'normal' ||
        /layout|paint|strict|content/.test(s.contain) ||
        /transform|perspective|filter/.test(s.willChange);
      const clipsOf = (el: HTMLElement) => {
        const clips: HTMLElement[] = [];
        let escaping: '' | 'absolute' | 'fixed' = '';
        for (let a: HTMLElement | null = el; a && a !== host; a = a.parentElement) {
          const s = getComputedStyle(a);
          if (
            (escaping === 'absolute' && (s.position !== 'static' || holdsFixed(s))) ||
            (escaping === 'fixed' && holdsFixed(s))
          )
            escaping = '';
          if (!escaping && s.overflowX !== 'visible') clips.push(a);
          if (s.position === 'absolute' || s.position === 'fixed') escaping = s.position;
        }
        return clips;
      };

      const measureNode = (node: Text, index: number) => {
        const text = short(node.textContent ?? '');
        if (!text || !shown(node.parentElement!)) return;
        const range = document.createRange();
        range.selectNodeContents(node);
        const clips = clipsOf(node.parentElement!);
        const allowed = allowedEllipsis(node.parentElement!, clips);
        for (const r of Array.from(range.getClientRects()).filter((x) => x.width > 0.5)) {
          // Only what is drawn can overlap: the part of a line a clipping box hides (past an
          // ellipsis) is not on screen, so it is cut to the box before the lines are paired. The
          // box is taken as drawn (its border box on screen), so a scaled or turned box clips
          // where it is painted, and a border is kept in: the check errs towards an overlap.
          const drawn = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
          for (const a of clips) {
            const c = a.getBoundingClientRect();
            drawn.left = Math.max(drawn.left, c.left);
            drawn.right = Math.min(drawn.right, c.right);
            // `overflow-x: clip` may leave the other axis visible.
            if (getComputedStyle(a).overflowY === 'visible') continue;
            drawn.top = Math.max(drawn.top, c.top);
            drawn.bottom = Math.min(drawn.bottom, c.bottom);
          }
          if (drawn.right - drawn.left > 0.5 && drawn.bottom - drawn.top > 0.5)
            lines.push({ node: index, text, ...drawn, height: r.height });
          // What an allowed ellipsis hides is not cut: the line is measured up to that box, so
          // the box itself must still fit inside every box around it and the scope. An ellipsis
          // hides the end of a line, never its start, so the left edge only guards a line
          // scrolled left of its box.
          const box = allowed && innerOf(allowed);
          const seen = box
            ? { left: Math.max(r.left, box.from), right: Math.min(r.right, box.to) }
            : r;
          if (outside(seen, left, right))
            cut.add(
              `"${text}" ${Math.round(seen.left)}..${Math.round(seen.right)} runs past the edge`,
            );
          for (const a of clips) {
            const inner = innerOf(a);
            if (outside(seen, inner.from, inner.to))
              cut.add(
                `"${text}" cut by ${a.className} content ${a.scrollWidth} > box ${a.clientWidth}`,
              );
          }
        }
      };

      const ctx = document.createElement('canvas').getContext('2d')!;
      const measureField = (field: HTMLInputElement) => {
        const value = field.value || field.placeholder;
        if (!value || !shown(field)) return;
        const s = getComputedStyle(field);
        ctx.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
        // The content box, from the border box: an input's clientWidth already leaves the
        // padding out in Chromium.
        const room = ['borderLeftWidth', 'borderRightWidth', 'paddingLeft', 'paddingRight'].reduce(
          (w, side) => w - parseFloat(s[side as 'paddingLeft']),
          field.getBoundingClientRect().width,
        );
        const needs = ctx.measureText(value).width;
        if (needs > room + 0.5)
          cut.add(`field "${short(value)}" needs ${Math.round(needs)} > room ${Math.round(room)}`);
      };

      const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      for (let i = 0, node = walker.nextNode(); node; i++, node = walker.nextNode())
        measureNode(node as Text, i);
      // One-line fields that draw their value as text; a textarea wraps it.
      const drawsText = ['text', 'search', 'email', 'url', 'tel', 'number'];
      host
        .querySelectorAll<HTMLInputElement>('input')
        .forEach((field) => drawsText.includes(field.type) && measureField(field));
      return { cut: Array.from(cut), lines };
    },
    [scope, skip] as const,
  );
}

/**
 * Pairs of lines from different text nodes drawn over each other: sharing more than 1 px across
 * and a quarter of the shorter one's height. A glyph box is taller than a tight `line-height`,
 * so stacked lines may touch by a pixel or two.
 */
function overlapsOf(lines: TextLine[]): string[] {
  const overlaps: string[] = [];
  lines.forEach((a, i) => {
    for (const b of lines.slice(i + 1)) {
      if (a.node === b.node) continue;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 1 && h > Math.min(a.height, b.height) / 4)
        overlaps.push(`"${a.text}" overlaps "${b.text}" by ${Math.round(w)} x ${Math.round(h)}`);
    }
  });
  return overlaps;
}

/**
 * No text in `scope` is cut: no line runs past the scope's box or the screen, no box clips it,
 * and no field is narrower than what it shows. The message lists each cut text.
 */
export async function noCutText(
  page: Page,
  scope: string,
  options: { where?: string; skip?: string[] } = {},
): Promise<void> {
  const { cut } = await measureText(page, scope, options.skip);
  expect(cut, `cut text ${options.where ?? ''}`).toEqual([]);
}

/** No two lines of text in `scope` are drawn over each other; the message names each pair. */
export async function noOverlappingText(
  page: Page,
  scope: string,
  options: { where?: string; skip?: string[] } = {},
): Promise<void> {
  const { lines } = await measureText(page, scope, options.skip);
  expect(overlapsOf(lines), `overlapping text ${options.where ?? ''}`).toEqual([]);
}
