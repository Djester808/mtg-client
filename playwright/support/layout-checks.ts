import { expect, type Page } from '@playwright/test';
import { NON_TEXT_INPUTS } from './ink';

// Finders separate the stable name from the measured diagnostic with a tab.
const diagnostic = (finding: string) => finding.slice(finding.indexOf('\t') + 1);

/** Page overflow, plus each scrolling box in a supplied dialog. */
export function findHorizontalScroll(
  page: Page,
  dialog?: string,
  skip: string[] = [],
): Promise<string[]> {
  return page.evaluate(
    ([scope, ignore]) => {
      const boxes = new Set([document.documentElement, document.querySelector('main.app-content')]);
      if (scope) {
        const host = document.querySelector(scope)!;
        for (const el of [host, ...Array.from(host.querySelectorAll('*'))]) {
          if (
            !ignore.some((sel) => el.closest(sel)) &&
            /auto|scroll/.test(getComputedStyle(el).overflowX)
          )
            boxes.add(el);
        }
      }
      const found: string[] = [];
      for (const el of boxes) {
        if (!el || el.scrollWidth <= el.clientWidth) continue;
        const name = [el.localName, ...Array.from(el.classList)].join('.');
        found.push(`${name}\t${el.scrollWidth - el.clientWidth} px sideways`);
      }
      return found;
    },
    [dialog, skip] as const,
  );
}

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
  const found = await findHorizontalScroll(page);
  const overflow = Math.max(0, ...found.map((f) => parseInt(diagnostic(f), 10)));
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
export function findClippedControls(
  page: Page,
  scope: string,
  skip: string[] = [],
): Promise<string[]> {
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
          // Screen-reader names are deliberately clipped to one pixel. `back-word` is the binder's
          // back label, hidden that way on a phone only (MtgEngine#1022).
          if (n.matches('.sr-only, .back-word') && n.clientWidth <= 1 && n.clientHeight <= 1)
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
    await findClippedControls(page, scope, options.skip),
    `clipped controls ${options.where ?? ''}`,
  ).toEqual([]);
}

/** One drawn line of a text node: `node` numbers the node, so two lines of one node match. */
interface TextLine {
  node: number;
  name: string;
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
 * it and the scope clips it (an ellipsis, a line clamp, or a box too small for its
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
      const name = (el: Element) => [el.localName, ...Array.from(el.classList)].join('.');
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
        el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) &&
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
        clips.find((clip) => {
          const s = getComputedStyle(clip);
          return (
            (s.textOverflow === 'ellipsis' || s.webkitLineClamp !== 'none') && marked(el, clip)
          );
        });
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
        for (let a: HTMLElement | null = el; a && a !== host.parentElement; a = a.parentElement) {
          const s = getComputedStyle(a);
          // The scope itself counts when it clips its own text: a clamp, or text it holds directly.
          if (a === host && a !== el && s.webkitLineClamp === 'none') break;
          if (
            (escaping === 'absolute' && (s.position !== 'static' || holdsFixed(s))) ||
            (escaping === 'fixed' && holdsFixed(s))
          )
            escaping = '';
          if (!escaping && (s.overflowX !== 'visible' || s.overflowY !== 'visible')) clips.push(a);
          if (s.position === 'absolute' || s.position === 'fixed') escaping = s.position;
        }
        return clips;
      };

      // A reader can scroll to lines outside a scrollport, so only `hidden` and `clip` cut.
      const clipsVertically = (style: CSSStyleDeclaration) =>
        style.overflowY === 'hidden' || style.overflowY === 'clip';
      // Whether two glyph boxes sit on one line: they share more than half of the shorter one's
      // height, so a small word beside a large one is one line and stacked lines are two.
      const sameLine = (a: DOMRect, b: DOMRect) =>
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.height, b.height) / 2;
      // Whether a line is one a clamp takes away: past the lines it keeps, counted in document
      // order, so a box turned upside down still keeps its first ones. No clamp takes none.
      const clampedAway = (clamp: HTMLElement | undefined) => {
        const lines: DOMRect[] = [];
        const walk = clamp && document.createTreeWalker(clamp, NodeFilter.SHOW_TEXT);
        for (let n = walk?.nextNode(); n; n = walk!.nextNode()) {
          if (!n.textContent!.trim() || !shown(n.parentElement!)) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          for (const r of Array.from(range.getClientRects()))
            if (r.width > 0.5 && !lines.some((line) => sameLine(line, r))) lines.push(r);
        }
        const keeps = clamp ? Number(getComputedStyle(clamp).webkitLineClamp) : NaN;
        return (r: DOMRect) => lines.findIndex((line) => sameLine(line, r)) >= keeps;
      };

      // The app locks the page scroller while a filter panel covers it (global.scss). What lies
      // past the fold outside that panel is scroll content, back when the panel closes. Text
      // inside the panel is measured as ever.
      const locked = (box: HTMLElement, el: HTMLElement) =>
        box.matches('main.app-content:has(app-card-grid-filters.cgf-covering)') &&
        !el.closest('app-card-grid-filters.cgf-covering');

      // What of a line its clipping boxes leave on screen, and which of them cut it downwards.
      // Only what is drawn can overlap: the part of a line a clipping box hides (past an
      // ellipsis) is not on screen, so it is cut to the box before the lines are paired. The
      // horizontal trim keeps the border, erring towards an overlap. Vertically, measure
      // against the inside edges so a thick border cannot hide a clipped line.
      const clipLine = (
        r: DOMRect,
        el: HTMLElement,
        clips: HTMLElement[],
        em: number,
        allowed: HTMLElement | undefined,
        clamped: (line: DOMRect) => boolean,
      ) => {
        const drawn = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        const cutBy: string[] = [];
        for (const a of clips) {
          const c = a.getBoundingClientRect();
          const style = getComputedStyle(a);
          if (style.overflowX !== 'visible') {
            drawn.left = Math.max(drawn.left, c.left);
            drawn.right = Math.min(drawn.right, c.right);
          }
          if (style.overflowY === 'visible') continue;
          // Screen pixels per layout pixel: a CSS scale draws the box's insides and the text
          // at another size. `offsetHeight` is whole pixels, so less than 1 px is no scale.
          const sy = Math.abs(c.height - a.offsetHeight) < 1 ? 1 : c.height / a.offsetHeight || 1;
          const top = c.top + a.clientTop * sy;
          const bottom = top + a.clientHeight * sy;
          // A glyph's box is a little taller than its font size, so it overhangs a tight line
          // box that hides nothing: only more than that past an edge is a cut.
          const overhang = Math.max(0, r.height - em * sy) / 2 + 0.5;
          // Only the part inside a scroller or clamp can reach an outer clip.
          if (
            clipsVertically(style) &&
            !locked(a, el) &&
            !(a === allowed && clamped(r)) &&
            drawn.bottom > drawn.top &&
            (drawn.top < top - overhang || drawn.bottom > bottom + overhang)
          )
            cutBy.push(name(a));
          drawn.top = Math.max(drawn.top, top);
          drawn.bottom = Math.min(drawn.bottom, bottom);
        }
        return { drawn, cutBy };
      };

      const measureNode = (node: Text, index: number) => {
        const text = short(node.textContent ?? '');
        if (!text || !shown(node.parentElement!)) return;
        const range = document.createRange();
        range.selectNodeContents(node);
        const label = name(node.parentElement!);
        const clips = clipsOf(node.parentElement!);
        const allowed = allowedEllipsis(node.parentElement!, clips);
        const em = parseFloat(getComputedStyle(node.parentElement!).fontSize);
        const clamped = clampedAway(allowed);
        for (const r of Array.from(range.getClientRects()).filter((x) => x.width > 0.5)) {
          const { drawn, cutBy } = clipLine(r, node.parentElement!, clips, em, allowed, clamped);
          for (const by of cutBy)
            cut.add(`${label} "${text}" cut by ${by}\t"${text}" cut by ${by} vertically`);
          if (drawn.right - drawn.left > 0.5 && drawn.bottom - drawn.top > 0.5)
            lines.push({ node: index, name: label, text, ...drawn, height: r.height });
          // What an allowed ellipsis hides is not cut: the line is measured up to that box, so
          // the box itself must still fit inside every box around it and the scope. An ellipsis
          // hides the end of a line, never its start, so the left edge only guards a line
          // scrolled left of its box.
          // A clamp draws its ellipsis at the end of a line it wraps, never past its side.
          const box =
            allowed && getComputedStyle(allowed).textOverflow === 'ellipsis' && innerOf(allowed);
          const seen = box
            ? { left: Math.max(r.left, box.from), right: Math.min(r.right, box.to) }
            : r;
          if (outside(seen, left, right))
            cut.add(
              `${label} "${text}" past edge\t"${text}" ${Math.round(seen.left)}..${Math.round(seen.right)} runs past the edge`,
            );
          for (const a of clips) {
            if (getComputedStyle(a).overflowX === 'visible') continue;
            const inner = innerOf(a);
            if (outside(seen, inner.from, inner.to))
              cut.add(
                `${label} "${text}" cut by ${name(a)}\t"${text}" cut by ${a.className} content ${a.scrollWidth} > box ${a.clientWidth}`,
              );
          }
        }
      };

      const ctx = document.createElement('canvas').getContext('2d')!;
      const measureField = (field: HTMLInputElement) => {
        const value = field.value || field.placeholder;
        if (!value || !shown(field)) return;
        const s = getComputedStyle(field);
        // A placeholder can be drawn lighter than a typed value, and so narrower.
        const face = field.value ? s : getComputedStyle(field, '::placeholder');
        ctx.font = `${face.fontStyle} ${face.fontWeight} ${face.fontSize} ${face.fontFamily}`;
        // The content box, from the border box: an input's clientWidth already leaves the
        // padding out in Chromium.
        const room = ['borderLeftWidth', 'borderRightWidth', 'paddingLeft', 'paddingRight'].reduce(
          (w, side) => w - parseFloat(s[side as 'paddingLeft']),
          field.getBoundingClientRect().width,
        );
        const needs = ctx.measureText(value).width;
        if (needs > room + 0.5)
          cut.add(
            `${name(field)} "${short(value)}"\tfield "${short(value)}" needs ${Math.round(needs)} > room ${Math.round(room)}`,
          );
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
        overlaps.push(
          `${a.name} "${a.text}" overlaps ${b.name} "${b.text}"\t"${a.text}" overlaps "${b.text}" by ${Math.round(w)} x ${Math.round(h)}`,
        );
    }
  });
  return overlaps;
}

export async function findCutText(page: Page, scope: string, skip: string[] = []) {
  return (await measureText(page, scope, skip)).cut;
}

export async function findOverlappingText(page: Page, scope: string, skip: string[] = []) {
  return overlapsOf((await measureText(page, scope, skip)).lines);
}

/** Both checks from the same settled lines when a sweep needs them together. */
export async function findTextLayout(page: Page, scope: string, skip: string[] = []) {
  const { cut, lines } = await measureText(page, scope, skip);
  return { cut, overlap: overlapsOf(lines) };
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
  const cut = Array.from(new Set((await findCutText(page, scope, options.skip)).map(diagnostic)));
  expect(cut, `cut text ${options.where ?? ''}`).toEqual([]);
}

/** No two lines of text in `scope` are drawn over each other; the message names each pair. */
export async function noOverlappingText(
  page: Page,
  scope: string,
  options: { where?: string; skip?: string[] } = {},
): Promise<void> {
  const overlaps = await findOverlappingText(page, scope, options.skip);
  expect(overlaps.map(diagnostic), `overlapping text ${options.where ?? ''}`).toEqual([]);
}

/** Minimum type at normal reader size, including generated text and SVG viewBox scaling. */
export function findSmallText(page: Page, scope: string, skip: string[] = []): Promise<string[]> {
  return page.evaluate(
    ([root, ignore, nonTextInputs]) => {
      const found: string[] = [];
      const host = document.querySelector(root)!;
      const hidden = (el: Element) => {
        if (el.closest('[data-may-be-small],.sr-only') || ignore.some((sel) => el.closest(sel)))
          return true;
        for (let a: Element | null = el; a; a = a.parentElement) {
          const s = getComputedStyle(a);
          if (
            s.opacity === '0' ||
            s.display === 'none' ||
            s.getPropertyValue('content-visibility') === 'hidden'
          )
            return true;
          if (s.overflowX !== 'visible') {
            const r = a.getBoundingClientRect();
            if (r.width <= 1 && r.height <= 1) return true;
          }
        }
        return false;
      };
      const measure = (el: Element) => {
        const take = (text: string, pseudo = '') => {
          const value = text.replace(/\s+/g, ' ').trim().slice(0, 30);
          if (!value) return;
          const s = getComputedStyle(el, pseudo || null);
          if (s.display === 'none' || s.visibility !== 'visible' || s.opacity === '0') return;
          const matrix = el instanceof SVGGraphicsElement ? el.getScreenCTM() : null;
          const px = parseFloat(s.fontSize) * (matrix ? Math.hypot(matrix.c, matrix.d) : 1);
          if (px > 0 && px < 12) {
            const name = [el.localName, ...Array.from(el.classList)].join('.');
            found.push(`${name}${pseudo} "${value}"\t${+px.toFixed(4)} px`);
          }
        };
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
          if (!el.matches(nonTextInputs)) {
            if (el.value) take(el.value);
            else if (el.matches(':placeholder-shown')) take(el.placeholder, '::placeholder');
          }
        } else if (el instanceof HTMLSelectElement) {
          for (const option of Array.from(el.options))
            if (option.selected || el.multiple || el.size > 1) take(option.label);
        } else if (!el.closest('option,script,style,title,desc,defs')) {
          for (const node of Array.from(el.childNodes)) {
            if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            if (range.getBoundingClientRect().width > 0) take(node.textContent);
          }
        }
        for (const pseudo of ['::before', '::after']) {
          const content = getComputedStyle(el, pseudo).content;
          // Bootstrap and Mana draw icons with private-use glyphs, not labels.
          if (content.startsWith('"') && !/^"[\uE000-\uF8FF]"$/.test(content))
            take(content.slice(1, content.lastIndexOf('"')), pseudo);
        }
      };
      for (const el of [host, ...Array.from(host.querySelectorAll('*'))]) {
        if (!hidden(el)) measure(el);
      }
      return found;
    },
    [scope, skip, NON_TEXT_INPUTS] as const,
  );
}

export async function noSmallText(
  page: Page,
  scope: string,
  options: { where?: string; skip?: string[] } = {},
): Promise<void> {
  expect(
    await findSmallText(page, scope, options.skip),
    `small text ${options.where ?? ''}`,
  ).toEqual([]);
}
