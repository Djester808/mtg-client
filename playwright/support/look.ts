import type { Page } from '@playwright/test';

/** A font face and a text size, as a user's settings would put them on the root. */
export interface Look {
  /** A CSS font family; '' leaves the app's own system stack in place. */
  font: string;
  scale: number;
}

/** DejaVu Sans is CI's system font, about 18% wider than Segoe UI. */
export const DEJAVU_200: Look = { font: "'DejaVu Sans'", scale: 2 };

/** Puts the font and text size on the root, as a user's settings would. */
export function setLook(page: Page, look: Look): Promise<void> {
  return page.evaluate(async ({ font, scale }) => {
    const root = document.documentElement.style;
    for (const prop of ['--font-body', '--font-display']) {
      if (font) root.setProperty(prop, font);
      else root.removeProperty(prop);
    }
    root.setProperty('--text-scale', String(scale));
    await document.fonts.ready;
  }, look);
}
