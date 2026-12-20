import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test, type Locator, type Page } from '@playwright/test';

/**
 * Where this test's captures go: `$CAPTURE_DIR/<project>/<name>.<ext>`, or null when
 * CAPTURE_DIR is not set. A spec's assertions never depend on a capture; CI sets no
 * CAPTURE_DIR, so it writes none.
 */
function capturePath(name: string, ext: string): string | null {
  const dir = process.env['CAPTURE_DIR'];
  if (!dir) return null;
  const file = name.replace(/[^\w.-]+/g, '-').replace(/^-|-$/g, '');
  return join(dir, test.info().project.name, `${file}.${ext}`);
}

/**
 * Photographs the page, or one element of it, into CAPTURE_DIR. Returns the path written, or
 * null when CAPTURE_DIR is not set and nothing was taken.
 */
export async function capture(page: Page, name: string, target?: Locator): Promise<string | null> {
  const path = capturePath(name, 'png');
  if (path) await (target ?? page).screenshot({ path });
  return path;
}

/** What a token-deep audit reads off one element (ui-strict.md § design-token audit). */
export interface ElementTokens {
  /** tag.class, and the accessible name or text when there is one. */
  element: string;
  fontFamily: string;
  fontSize: string;
  fontWeight: string;
  lineHeight: string;
  letterSpacing: string;
  textTransform: string;
  color: string;
  background: string;
  /** top right bottom left */
  padding: string;
  /** width style colour, per side when they differ */
  border: string;
  borderRadius: string;
  box: { x: number; y: number; width: number; height: number };
}

/**
 * The computed type, colour, padding, border and box of every element the locator matches,
 * in document order. With a name and CAPTURE_DIR set, also writes them as `<name>.json` beside
 * the captures, for the per-screen `element | property | measured | expected` table.
 */
export async function tokenDump(locator: Locator, name?: string): Promise<ElementTokens[]> {
  const dump = await locator.evaluateAll((els) =>
    els.map((el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const sides = ['top', 'right', 'bottom', 'left'];
      const edge = (side: string) =>
        ['width', 'style', 'color'].map((p) => s.getPropertyValue(`border-${side}-${p}`)).join(' ');
      const edges = sides.map(edge);
      const label = (el.getAttribute('aria-label') || el.textContent || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 40);
      const classes = Array.from(el.classList).join('.');
      return {
        element: `${el.tagName.toLowerCase()}${classes ? '.' + classes : ''}${label ? ` "${label}"` : ''}`,
        fontFamily: s.fontFamily,
        fontSize: s.fontSize,
        fontWeight: s.fontWeight,
        lineHeight: s.lineHeight,
        letterSpacing: s.letterSpacing,
        textTransform: s.textTransform,
        color: s.color,
        background: s.backgroundColor,
        padding: sides.map((side) => s.getPropertyValue(`padding-${side}`)).join(' '),
        border: new Set(edges).size === 1 ? edges[0] : edges.join(' / '),
        borderRadius: s.borderRadius,
        box: { x: r.x, y: r.y, width: r.width, height: r.height },
      };
    }),
  );
  const path = name ? capturePath(name, 'json') : null;
  if (path) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(dump, null, 2));
  }
  return dump;
}
