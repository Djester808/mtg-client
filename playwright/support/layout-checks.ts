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
 * content), or, for a field, when its value or placeholder is wider than the field.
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
      const short = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 30);
      const shown = (el: Element) =>
        !ignore.some((sel) => el.closest(sel)) && el.checkVisibility({ checkVisibilityCSS: true });
      const outside = (r: DOMRect, from: number, to: number) =>
        r.left < from - 0.5 || r.right > to + 0.5;

      // The boxes between the text and the scope that clip what runs past them (an ellipsis is
      // only paint: the text's own box still runs on past the clipping box).
      const clipsOf = (el: HTMLElement) => {
        const clips: HTMLElement[] = [];
        for (let a: HTMLElement | null = el; a && a !== host; a = a.parentElement)
          if (getComputedStyle(a).overflowX !== 'visible') clips.push(a);
        return clips;
      };

      const measureNode = (node: Text, index: number) => {
        const text = short(node.textContent ?? '');
        if (!text || !shown(node.parentElement!)) return;
        const range = document.createRange();
        range.selectNodeContents(node);
        const clips = clipsOf(node.parentElement!);
        for (const r of Array.from(range.getClientRects()).filter((x) => x.width > 0.5)) {
          lines.push({
            node: index,
            text,
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
          });
          if (outside(r, left, right))
            cut.add(`"${text}" ${Math.round(r.left)}..${Math.round(r.right)} runs past the edge`);
          for (const a of clips) {
            const inner = a.getBoundingClientRect().left + a.clientLeft;
            if (outside(r, inner, inner + a.clientWidth))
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
      host.querySelectorAll<HTMLInputElement>('input, textarea').forEach(measureField);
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
      if (w > 1 && h > Math.min(a.bottom - a.top, b.bottom - b.top) / 4)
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
