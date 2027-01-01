import { expect, type Page } from '@playwright/test';
import { settle } from './settle';

/** A font face and a text size, as a user's settings would put them on the root. */
export interface Look {
  /** A CSS font family; '' leaves the app's own system stack in place. */
  font: string;
  scale: number;
}

/** DejaVu Sans is CI's system font, about 18% wider than Segoe UI. */
export const DEJAVU_200: Look = { font: "'DejaVu Sans'", scale: 2 };

/**
 * The faces a run can draw in. CI's Linux runner draws the system stack as DejaVu Sans;
 * `system` takes the override off again and leaves the app's own stack.
 */
const FACES = { dejavu: "'DejaVu Sans'", system: '' } as const;
export type Face = keyof typeof FACES;

/**
 * Draws the page in `face`: BOTH `--font-body` and `--font-display`, the two tokens every
 * stylesheet reads (overriding only the body face showed 87 px locally against 40 px on CI,
 * #173). The sheet is adopted by the open document now and, through an init script, by every
 * document the page loads later, so it holds across `goto` and reloads. `!important` keeps an
 * inline token from winning. Each call rewrites the one sheet, so the last face asked for is
 * the one drawn. Then checks, by computed style, that an element set in each token draws the
 * face, and that the face is installed: a missing font falls back silently.
 * Call it before or after the page opens.
 */
export async function fonts(page: Page, face: Face): Promise<void> {
  const family = FACES[face];
  const adopt = (f: string) => {
    const doc = document as Document & { kitFace?: CSSStyleSheet };
    if (!doc.kitFace) {
      doc.kitFace = new CSSStyleSheet();
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, doc.kitFace];
    }
    doc.kitFace.replaceSync(
      f ? `:root { --font-body: ${f} !important; --font-display: ${f} !important; }` : '',
    );
  };
  await page.addInitScript(adopt, family);
  await page.evaluate(adopt, family);
  if (!family) {
    const drawn = await page.evaluate(() =>
      ['--font-body', '--font-display'].map((t) =>
        getComputedStyle(document.documentElement).getPropertyValue(t).trim(),
      ),
    );
    expect(drawn, 'both font tokens back to the app stack').not.toContain("'DejaVu Sans'");
    return;
  }
  const drawn = await page.evaluate(async (f) => {
    await document.fonts.ready;
    const drawnIn = (token: string) => {
      const probe = document.createElement('span');
      probe.style.fontFamily = `var(${token})`;
      document.documentElement.append(probe);
      const used = getComputedStyle(probe).fontFamily;
      probe.remove();
      return used.replace(/["']/g, '');
    };
    // A face that is not installed measures the same as the fallback it lands on.
    const ctx = document.createElement('canvas').getContext('2d')!;
    const width = (font: string) => ((ctx.font = `40px ${font}`), ctx.measureText('mmWil').width);
    return {
      '--font-body': drawnIn('--font-body'),
      '--font-display': drawnIn('--font-display'),
      installed: width(`${f}, monospace`) !== width('monospace'),
    };
  }, family);
  const name = family.replace(/'/g, '');
  expect(drawn, `both font tokens draw ${name}, and it is installed`).toEqual({
    '--font-body': name,
    '--font-display': name,
    installed: true,
  });
}

/**
 * The control height `--ctl-h` should have, worked out on its own rather than read from the
 * token: 44 px on touch or below `$bp-phone` (640 px), 36 px with a mouse. Pass the project's
 * `hasTouch`, never a project name.
 */
export function ctlHeight(touch: boolean | undefined, width: number): number {
  return touch || width < 640 ? 44 : 36;
}

/** Reader settings and the intermediate and extreme sizes covered by layout sweeps. */
export type TextScale = 0.85 | 1 | 1.25 | 1.5 | 1.6 | 2;

/**
 * Sets the reader's text size the way `UiPreferencesService.apply` writes it (`--text-scale`,
 * and `data-large-text` from 125%), checks the computed token, and waits for the reflow.
 * For a mid-transition measurement, pause finite animations halfway in the same task as the write.
 * Call it once the page is open: the service writes its own value when the app boots.
 */
export async function textScale(
  page: Page,
  scale: TextScale,
  motion: 'settle' | 'midpoint' = 'settle',
): Promise<void> {
  const token = await page.evaluate(
    async ({ s, motion }) => {
      const root = document.documentElement;
      root.style.setProperty('--text-scale', String(s));
      root.toggleAttribute('data-large-text', s >= 1.25);
      if (motion === 'midpoint') {
        // `getAnimations` brings style up to date first, so it lists what the change started.
        // An endless animation has no half-way, and `settle` does not wait on one either.
        for (const a of document.getAnimations()) {
          const end = Number(a.effect?.getComputedTiming().endTime);
          if (!Number.isFinite(end)) continue;
          a.pause();
          a.currentTime = end / 2;
        }
      }
      await document.fonts.ready;
      return getComputedStyle(root).getPropertyValue('--text-scale').trim();
    },
    { s: scale, motion },
  );
  expect(token, '--text-scale on the root').toBe(String(scale));
  if (motion === 'settle') await settle(page);
}

/** Puts the font and text size on the root, as a user's settings would. */
export async function setLook(page: Page, { font, scale }: Look): Promise<void> {
  await page.evaluate((face) => {
    const root = document.documentElement.style;
    for (const prop of ['--font-body', '--font-display']) {
      if (face) root.setProperty(prop, face);
      else root.removeProperty(prop);
    }
  }, font);
  await textScale(page, scale as TextScale);
}

/** Linux draws the system stack as DejaVu Sans, so a face's name does not say how wide it is. */
export const wideFace = (page: Page) =>
  page.evaluate(() => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    const width = (font: string) => ((ctx.font = '40px ' + font), ctx.measureText('mmWil').width);
    return width(getComputedStyle(document.body).fontFamily) >= width("'DejaVu Sans'");
  });
