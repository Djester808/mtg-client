import type { Page } from '@playwright/test';
import { settle, settleLayout } from './settle';

// Limits a whole page has to stay within (MtgEngine#1165): each is a number measured on the
// drawn boxes, so a header that grows over several correct changes is caught by its sum. The
// table of pages and their limits is page-limits.spec.ts; this file only measures.

export type Rule =
  | 'primary'
  | 'header-buttons'
  | 'same-panel'
  | 'empty-strip'
  | 'empty-panel'
  | 'weak-heading';

export interface Limits {
  /** Purple filled buttons on the page, most. */
  primary: number;
  /** Buttons in the header: below `$bp-phone` and from it up. */
  headerButtons: { phone: number; desktop: number };
  /** An empty stretch between two controls of a row, as a share of the row's width. */
  emptyStrip: number;
  /** A panel's drawn content, as the least share of the panel before squeezed content fails. */
  panelUse: number;
  /** Smallest size of a heading, px. */
  headingPx: number;
}

export const LIMITS: Limits = {
  primary: 1,
  headerButtons: { phone: 3, desktop: 6 },
  emptyStrip: 0.4,
  panelUse: 0.5,
  headingPx: 14,
};

export interface Finding {
  rule: Rule;
  /** Stable words a known fault matches on: names, never positions. */
  key: string;
  /** The measured number. */
  detail: string;
}

export interface Measured {
  findings: Finding[];
  /** What the checks looked at: a spec asserts these, so an empty page cannot pass. */
  seen: { headerButtons: number; headings: number; controls: number; panels: number };
}

/** A phone is below `$bp-phone` (styles/_breakpoints.scss). */
const BP_PHONE = 640;

interface Raw {
  primary: string[];
  header: string[] | null;
  strips: { name: string; share: number }[];
  panels: { name: string; use: number; why: string }[];
  controls: number;
  panelCount: number;
}

/** Runs in the page: everything read from drawn boxes and computed styles, never class names. */
function read(
  page: Page,
  header: string | null,
  emptyStrip: number,
  panelUse: number,
): Promise<Raw> {
  return page.evaluate(
    ([headerSelector, strip, use]) => {
      const root = document.querySelector<HTMLElement>('main.app-content') ?? document.body;
      const CONTROL =
        'button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=combobox]';
      const drawn = (el: Element) => {
        const r = el.getBoundingClientRect();
        if (r.width <= 1 || r.height <= 1) return false;
        if (el.closest('[inert],.sr-only')) return false;
        return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      };
      const label = (el: Element) =>
        (
          el.getAttribute('aria-label') ||
          el.textContent ||
          el.getAttribute('value') ||
          el.getAttribute('placeholder') ||
          ''
        )
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 40);
      const rgb = (css: string) => (css.match(/[\d.]+/g) ?? []).map(Number);
      const colour = (token: string) => {
        const probe = document.createElement('i');
        probe.style.color = `var(${token}, rgb(184 0 224))`;
        document.body.append(probe);
        const value = getComputedStyle(probe).color;
        probe.remove();
        return rgb(value);
      };
      const accent = colour('--accent');
      const isAccent = (c: number[]) =>
        (c[3] ?? 1) >= 0.9 && [0, 1, 2].every((i) => Math.abs(accent[i] - c[i]) < 9);
      const filled = (el: Element) => {
        const s = getComputedStyle(el);
        if (isAccent(rgb(s.backgroundColor))) return true;
        return (s.backgroundImage.match(/rgba?\([^)]*\)/g) ?? []).some((c) => isAccent(rgb(c)));
      };
      /** A choice, not an action: a tab, a radio, a switch, a toggle that is on. */
      const chosen = (el: Element) =>
        el.matches(
          '[aria-pressed=true],[aria-checked=true],[aria-selected=true],' +
            '[aria-current]:not([aria-current=false]),' +
            '[role=tab],[role=radio],[role=switch],[role=checkbox],[role=option]',
        );
      /** A button that can be pressed on this screen now: not off, off to a side or a toast's. */
      const offered = (el: Element) => {
        if (el.matches(':disabled,[aria-disabled=true]')) return false;
        if (el.closest('[role=status],[role=alert]')) return false;
        const r = el.getBoundingClientRect();
        return r.right > 0 && r.left < innerWidth && r.bottom + scrollY > 0;
      };
      const buttons = (within: Element) =>
        Array.from(
          within.querySelectorAll('button,[role=button],a[href],input[type=submit]'),
        ).filter((el) => {
          if (!drawn(el)) return false;
          if (!el.matches('a')) return true;
          // A link counts when it is drawn as a button: a fill or a border of its own.
          const s = getComputedStyle(el);
          const fill = (rgb(s.backgroundColor)[3] ?? 1) > 0 && s.backgroundColor !== 'transparent';
          const edge = parseFloat(s.borderTopWidth) > 0 && (rgb(s.borderTopColor)[3] ?? 1) > 0;
          return fill || edge;
        });

      const headerButtons = () => {
        if (!headerSelector) return null;
        const host = document.querySelector(headerSelector);
        if (!host) throw new Error('no header ' + headerSelector);
        // Commands only: the way back, the cover picture and what sits in the name block (its
        // pencil, its tag chip, the eye on its value) belong to the name.
        return buttons(host)
          .filter(
            (el) => !el.closest('.back-btn,.header-cover,.header-title,.tools-lead,.deck-identity'),
          )
          .map(label);
      };

      // Text, pictures and controls, each with its box: what a strip of a row may hold.
      type Box = { left: number; right: number; top: number; bottom: number; el: Element | null };
      const box = (r: DOMRect, el: Element | null): Box => ({
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        el,
      });
      const controls = Array.from(root.querySelectorAll(CONTROL)).filter(
        (el) => drawn(el) && !el.parentElement!.closest(CONTROL),
      );
      const texts: { node: Text; rects: DOMRect[] }[] = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent!.trim() || !drawn(node.parentElement!)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const rects = Array.from(range.getClientRects()).filter((r) => r.width > 1);
        texts.push({ node: node as Text, rects });
      }
      const pictures = Array.from(root.querySelectorAll('img,svg,canvas,app-tile-art'));
      const things: Box[] = [
        ...controls.map((el) => box(el.getBoundingClientRect(), el)),
        ...texts
          .filter((t) => !t.node.parentElement!.closest(CONTROL))
          .flatMap((t) => t.rects.map((r) => box(r, null))),
        ...pictures
          .filter((el) => drawn(el) && !el.closest(CONTROL))
          .map((el) => box(el.getBoundingClientRect(), null)),
      ];

      const name = (el: Element) => label(el) || el.localName;
      const sameLine = (a: Box, b: Box) =>
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >
        Math.min(a.bottom - a.top, b.bottom - b.top) / 2;
      /** The empty stretch right of one control, when it is a hole in its row. */
      const stripRightOf = (a: Box) => {
        const b = things
          .filter((t) => t !== a && t.left >= a.right - 1 && sameLine(a, t))
          .sort((x, y) => x.left - y.left)[0];
        // Text or a picture next to it fills the gap.
        if (!b?.el) return null;
        let row: Element = a.el!;
        // A `display: contents` box has no width of its own: the row is the next one out.
        while (!row.contains(b.el) || !row.getBoundingClientRect().width) row = row.parentElement!;
        const s = getComputedStyle(row);
        const r = row.getBoundingClientRect();
        const left = r.left + parseFloat(s.paddingLeft) + parseFloat(s.borderLeftWidth);
        const right = r.right - parseFloat(s.paddingRight) - parseFloat(s.borderRightWidth);
        const share = (b.left - a.right) / (right - left);
        if (share <= strip) return null;
        // Left and right groups: everything before the gap starts at the row's left edge and
        // everything after it ends at the row's right edge.
        const band = things.filter(
          (t) => t.el && row.contains(t.el) && t.top < a.bottom && t.bottom > a.top,
        );
        const first = Math.min(...band.map((t) => t.left));
        const last = Math.max(...band.map((t) => t.right));
        if (first - left <= 16 && right - last <= 16) return null;
        return { name: name(a.el!) + ' | ' + name(b.el), share };
      };

      /** A panel draws its own edge or ground and is big enough to hold a block. */
      const isPanel = (el: Element) => {
        const r = el.getBoundingClientRect();
        if (!drawn(el) || r.width < 200 || r.height < 150) return false;
        // A side panel or a sheet is a panel at any size: on a phone it covers the page.
        if (el.matches('aside,[role=dialog]')) return true;
        // The page's own ground is not: a column centred on it has air beside it by design.
        const whole = root.getBoundingClientRect();
        if (r.width >= whole.width * 0.95 && r.height >= whole.height * 0.95) return false;
        const s = getComputedStyle(el);
        const edged = parseFloat(s.borderTopWidth) > 0 && (rgb(s.borderTopColor)[3] ?? 1) > 0;
        const ground = (rgb(s.backgroundColor)[3] ?? 1) > 0 && s.backgroundColor !== 'transparent';
        return edged || ground;
      };
      /** The share of a panel that the box round its drawn content covers; 1 when it is empty. */
      const usedShare = (panel: Element) => {
        const inside = [
          ...texts.filter((t) => panel.contains(t.node)).flatMap((t) => t.rects),
          ...Array.from(panel.querySelectorAll(CONTROL + ',img,svg,canvas,app-tile-art'))
            .filter(drawn)
            .map((el) => el.getBoundingClientRect()),
        ];
        if (!inside.length) return 1;
        const r = panel.getBoundingClientRect();
        const w =
          Math.min(r.right, Math.max(...inside.map((x) => x.right))) -
          Math.max(r.left, Math.min(...inside.map((x) => x.left)));
        const h =
          Math.min(r.bottom, Math.max(...inside.map((x) => x.bottom))) -
          Math.max(r.top, Math.min(...inside.map((x) => x.top)));
        return (w * h) / (r.width * r.height);
      };
      const scrolls = (el: Element) =>
        /auto|scroll/.test(getComputedStyle(el).overflowY) &&
        el.clientHeight > 0 &&
        el.scrollHeight > el.clientHeight + 1;
      const cut = (el: Element) =>
        getComputedStyle(el).textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1;
      /**
       * Half empty alone is air. It is a fault when the content is squeezed at the same time:
       * a box that scrolls, a name cut with an ellipsis, or words wrapped while the panel has
       * the width for them.
       */
      const squeeze = (panel: Element) => {
        const boxes = [panel, ...Array.from(panel.querySelectorAll('*'))].filter(drawn);
        if (boxes.some(scrolls)) return 'a box scrolls';
        if (boxes.some(cut)) return 'a name is cut';
        const width = panel.getBoundingClientRect().width;
        const wrapped = texts.some(
          (t) =>
            panel.contains(t.node) &&
            // Lines, not boxes: a cut name has two boxes side by side.
            new Set(t.rects.map((x) => Math.round(x.top))).size > 1 &&
            t.rects.reduce((sum, x) => sum + x.width, 0) <= width - 32 &&
            t.node.parentElement!.getBoundingClientRect().width < width * use,
        );
        return wrapped ? 'words wrap in a narrow column' : null;
      };

      const panels = Array.from(
        root.querySelectorAll('aside,section,div,article,[role=dialog]'),
      ).filter(isPanel);
      return {
        primary: buttons(root)
          .filter((el) => filled(el) && !chosen(el) && offered(el))
          .map(label),
        header: headerButtons(),
        strips: things
          .filter((t) => t.el)
          .map(stripRightOf)
          .flatMap((s) => (s ? [s] : [])),
        panels: panels.flatMap((panel) => {
          const share = usedShare(panel);
          const why = share < use ? squeeze(panel) : null;
          return why ? [{ name: label(panel).slice(0, 30), use: share, why }] : [];
        }),
        controls: controls.length,
        panelCount: panels.length,
      };
    },
    [header, emptyStrip, panelUse] as const,
  );
}

/** Headings by role, each against the first text drawn under it. */
async function weakHeadings(page: Page, minPx: number) {
  return page.getByRole('heading').evaluateAll((all, min) => {
    const drawn = (el: Element) => {
      const r = el.getBoundingClientRect();
      return (
        r.width > 1 &&
        r.height > 1 &&
        !el.closest('.sr-only,[inert]') &&
        el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      );
    };
    const headings = all.filter(drawn);
    /** The nearest text below, within the closest block that holds any. */
    const textUnder = (heading: Element) => {
      const own = heading.getBoundingClientRect();
      let under: Element | null = null;
      for (let box = heading.parentElement; box && !under; box = box.parentElement) {
        let top = Infinity;
        const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const parent = node.parentElement!;
          if (!node.textContent!.trim() || !drawn(parent)) continue;
          // A drawn initial or icon is a picture, not the text under the heading.
          if (parent.closest('[aria-hidden=true]')) continue;
          if (headings.some((h) => h.contains(parent))) continue;
          // The text's own box: bare text sits in a parent that starts above the heading.
          const range = document.createRange();
          range.selectNodeContents(node);
          const r = range.getBoundingClientRect();
          if (r.top < own.bottom - 4 || r.left >= own.right || r.right <= own.left) continue;
          if (r.top < top) {
            top = r.top;
            under = parent;
          }
        }
        if (box === document.body) break;
      }
      return under;
    };
    const found: { name: string; detail: string }[] = [];
    for (const heading of headings) {
      const hs = getComputedStyle(heading);
      const size = parseFloat(hs.fontSize);
      const weight = Number(hs.fontWeight);
      const name = (heading.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
      const under = textUnder(heading);
      const us = under && getComputedStyle(under);
      const below = us ? `${parseFloat(us.fontSize)} px ${us.fontWeight}` : 'nothing';
      const stronger = !us || size > parseFloat(us.fontSize) || weight > Number(us.fontWeight);
      if (size < min || !stronger)
        found.push({ name, detail: `${size} px ${weight}, over ${below}` });
    }
    return { found, count: headings.length };
  }, minPx);
}

/** Every rule but `same-panel` on the page as it stands. `header: null` is a page without one. */
export async function measureLimits(
  page: Page,
  header: string | null,
  limits: Limits = LIMITS,
): Promise<Measured> {
  await settleLayout(page);
  const width = page.viewportSize()!.width;
  const raw = await read(page, header, limits.emptyStrip, limits.panelUse);
  const headings = await weakHeadings(page, limits.headingPx);
  const findings: Finding[] = [];
  if (raw.primary.length > limits.primary)
    findings.push({
      rule: 'primary',
      key: raw.primary.join(' | '),
      detail: `${raw.primary.length} purple buttons, ${limits.primary} allowed`,
    });
  const most = width < BP_PHONE ? limits.headerButtons.phone : limits.headerButtons.desktop;
  if (raw.header && raw.header.length > most)
    findings.push({
      rule: 'header-buttons',
      key: raw.header.join(' | '),
      detail: `${raw.header.length} buttons in the header, ${most} allowed`,
    });
  for (const s of raw.strips)
    findings.push({
      rule: 'empty-strip',
      key: s.name,
      detail: `${Math.round(s.share * 100)}% of the row is empty between them`,
    });
  for (const p of raw.panels)
    findings.push({
      rule: 'empty-panel',
      key: p.name,
      detail: `content uses ${Math.round(p.use * 100)}% of the panel and ${p.why}`,
    });
  for (const h of headings.found)
    findings.push({ rule: 'weak-heading', key: h.name, detail: h.detail });
  return {
    findings,
    seen: {
      headerButtons: raw.header?.length ?? 0,
      headings: headings.count,
      controls: raw.controls,
      panels: raw.panelCount,
    },
  };
}

/** The open menus, dialogs and side panels: each named, with the tab it has chosen. */
function surfaces(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('[role=dialog],[role=menu],[role=listbox],aside'))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.width > 1 &&
          r.height > 1 &&
          r.left < innerWidth &&
          r.right > 0 &&
          !el.closest('[inert]') &&
          el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        );
      })
      .map((el) => {
        const id = el.getAttribute('aria-labelledby');
        const title =
          el.getAttribute('aria-label') ??
          (id
            ? document.getElementById(id)?.textContent
            : el.querySelector('h1,h2,h3')?.textContent);
        const tab = el.querySelector('[role=tab][aria-selected=true]')?.textContent;
        return [el.getAttribute('role') ?? el.localName, title, tab]
          .map((s) => (s ?? '').replace(/\s+/g, ' ').trim())
          .join(' ');
      }),
  );
}

/**
 * Presses every button of the header and names what opens: two buttons that open the same panel
 * are one button too many. A button that leaves the page (Back) is not pressed, and a press
 * that would write (Copy to My Decks) is refused: only the binder's query is a POST that reads.
 * `reopen` brings the page back when a panel does not close on Escape.
 */
export async function samePanel(
  page: Page,
  header: string,
  reopen: () => Promise<void>,
): Promise<{ findings: Finding[]; opened: string[] }> {
  const writes = '**/api/**';
  await page.route(writes, (r) =>
    r.request().method() === 'GET' || r.request().url().endsWith('/query')
      ? r.fallback()
      : r.fulfill({ status: 409, json: { title: 'Refused by the page limits' } }),
  );
  const result = await pressEach(page, header, reopen);
  await page.unroute(writes);
  return result;
}

async function pressEach(
  page: Page,
  header: string,
  reopen: () => Promise<void>,
): Promise<{ findings: Finding[]; opened: string[] }> {
  const buttons = () =>
    page
      .locator(header)
      .getByRole('button')
      .filter({ visible: true })
      .and(page.locator(':not([aria-label^="Back"])'));
  const opened = new Map<string, { place: number; label: string }>();
  const findings: Finding[] = [];
  const count = await buttons().count();
  for (let i = 0; i < count; i++) {
    const button = buttons().nth(i);
    const label = ((await button.getAttribute('aria-label')) ?? (await button.innerText()))
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40);
    const before = await surfaces(page);
    await button.press('Enter');
    await settle(page);
    const fresh = (await surfaces(page)).filter((s) => !before.includes(s));
    for (const surface of fresh) {
      // By place in the header, not by name: two buttons may carry the same words.
      const other = opened.get(surface);
      if (other && other.place !== i)
        findings.push({ rule: 'same-panel', key: `${other.label} | ${label}`, detail: surface });
      else opened.set(surface, { place: i, label });
    }
    if (!fresh.length) {
      // A press that opens nothing (rename) still changes the header: start clean.
      await reopen();
      continue;
    }
    await page.keyboard.press('Escape');
    await settle(page);
    if ((await surfaces(page)).length > before.length) await reopen();
  }
  return { findings, opened: Array.from(opened.keys()) };
}
