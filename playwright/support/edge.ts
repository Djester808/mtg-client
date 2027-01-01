import { type Locator } from '@playwright/test';

/**
 * The red, green and blue of an opaque computed colour, 0 to 255. A `color-mix()` fill computes
 * to `color(srgb r g b)` with channels from 0 to 1, not to `rgb()`.
 */
export function channels(c: string): number[] {
  const [r, g, b] = c
    .match(/[\d.]+/g)!
    .slice(0, 3)
    .map(Number);
  return c.startsWith('color(srgb') ? [r * 255, g * 255, b * 255] : [r, g, b];
}

/** The contrast ratio of two opaque computed colours, as WCAG computes it. */
export function contrast(one: string, two: string): number {
  const lum = (c: string) => {
    const [r, g, b] = channels(c).map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [a, b] = [lum(one), lum(two)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

/** An element's border against the nearest opaque fill behind it. */
export async function edgeContrast(el: Locator): Promise<number> {
  const [edge, behind] = await el.evaluate((n) => {
    let up = n.parentElement;
    const opaque = (c: string) => !/rgba\(.*,\s*0(\.\d+)?\)$/.test(c) && c !== 'transparent';
    while (up && !opaque(getComputedStyle(up).backgroundColor)) up = up.parentElement;
    return [
      getComputedStyle(n).borderTopColor,
      getComputedStyle(up ?? document.body).backgroundColor,
    ];
  });
  return contrast(edge, behind);
}
