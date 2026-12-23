import type { Page } from '@playwright/test';

export const NON_TEXT_INPUTS =
  '[type=checkbox],[type=radio],[type=range],[type=color],[type=image],[type=file]';

/** One drawn piece of a page: its ink over what is behind it, and its type. */
export interface Ink {
  /** `text div.chart-sub`, `icon i.bi.bi-x`: what it is, for a failure message. */
  what: string;
  text: string;
  /** WCAG 2.2 contrast of the ink, over the background it reads worst on. */
  ratio: number;
  /** 4.5 for text; 3 for text of 24 px (18.66 px bold) and for icons. */
  need: number;
  px: number;
  family: string;
}

export interface InkOptions {
  /** Leave out what sits inside any of these selectors. */
  skip?: string[];
  /**
   * Pictures laid under a host's content: `layer`, an element inside `host`, drawn at its own
   * opacity. For an image painted on the host itself, use ':scope' as the layer.
   * A picture's pixels cannot be read from its style, so the caller names the grey
   * (0 to 255) to hold the ink over; 255 is the lightest picture there is.
   */
  pictures?: { host: string; layer: string; grey: number }[];
}

/**
 * Every visible text, `bi` icon, field value and placeholder in `scope` (the elements it matches
 * and all inside them), read as the browser draws it: the computed colour, through every opacity
 * above it, over each background stacked behind it. Behind a gradient it is held to the stop it
 * reads worst on, and the chosen option of a `ctl-segmented` is read over the sliding thumb.
 * `unread` names what sits on a picture no `pictures` entry stands for: it was not measured, so
 * a spec that ignores it has a hole. Under forced colours the computed values are the system's.
 * textCount counts measured text only, inside main for whole-page scans to exclude the shell.
 */
export function readInk(
  page: Page,
  scope: string,
  options: InkOptions = {},
): Promise<{ inks: Ink[]; unread: string[]; textCount: number }> {
  return page.evaluate(
    ([scope, skip, pictures, nonTextInputs]) => {
      const rgba = (css: string) => {
        const [r, g, b, a = 1] = css.match(/[\d.]+/g)!.map(Number);
        return { c: [r, g, b], a };
      };
      const over = (back: number[], c: number[], a: number) =>
        back.map((v, i) => c[i] * a + v * (1 - a));
      const lum = (rgb: number[]) => {
        const [r, g, b] = rgb.map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const contrast = (a: number[], b: number[]) => {
        const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
      };
      const opacity = (el: Element) => parseFloat(getComputedStyle(el).opacity);
      const chainOf = (el: Element) => {
        const chain: Element[] = [];
        for (let e: Element | null = el; e; e = e.parentElement) chain.unshift(e);
        return chain;
      };

      // What can be behind `el`: one colour, or one per colour stop where a layer is a gradient.
      const behind = (el: Element) => {
        let backs = [[255, 255, 255]];
        let unread = false;
        for (const e of chainOf(el)) {
          const s = getComputedStyle(e);
          const fill = rgba(s.backgroundColor);
          backs = backs.map((b) => over(b, fill.c, fill.a));
          if (s.backgroundImage !== 'none') {
            const stops = (s.backgroundImage.match(/rgba?\([^)]*\)/g) ?? []).map(rgba);
            const picture = pictures.find((p) => p.layer === ':scope' && e.matches(p.host));
            if (picture && s.backgroundImage.startsWith('url('))
              backs = [Array(3).fill(picture.grey)];
            else if (!s.backgroundImage.startsWith('linear-gradient') || !stops.length)
              unread = true;
            else backs = stops.flatMap((st) => backs.map((b) => over(b, st.c, st.a)));
          }
          for (const { host, layer, grey } of pictures) {
            const picture = e.matches(host) ? e.querySelector(layer) : null;
            if (!picture || picture.contains(el)) continue;
            backs = backs.map((b) => over(b, [grey, grey, grey], opacity(picture)));
          }
          const thumb = e.matches('[role="radio"][aria-checked="true"]')
            ? e.parentElement!.querySelector('.ctl-seg-thumb')
            : null;
          if (thumb) {
            const t = rgba(getComputedStyle(thumb).backgroundColor);
            backs = backs.map((b) => over(b, t.c, t.a * opacity(thumb)));
          }
        }
        return { backs, unread };
      };
      const named = (el: Element) =>
        [el.tagName.toLowerCase(), ...Array.from(el.classList)].join('.');

      let textCount = 0;
      const inks: Ink[] = [];
      const unread: string[] = [];
      const take = (el: Element, kind: string, text: string, pseudo?: string) => {
        const alpha = chainOf(el).reduce((a, e) => a * opacity(e), 1);
        if (alpha === 0) return;
        const what = `${kind} ${named(el)}${pseudo ?? ''}`;
        const { backs, unread: blocked } = behind(el);
        if (blocked) return void unread.push(`${what} "${text}"`);
        const s = getComputedStyle(el, pseudo);
        const { c, a } = rgba(s.color);
        const px = parseFloat(s.fontSize);
        const large = px >= 24 || (px >= 18.66 && parseInt(s.fontWeight, 10) >= 700);
        if (kind === 'text' && (scope !== 'body' || el.closest('main'))) textCount++;
        inks.push({
          what,
          text: text.slice(0, 30),
          ratio: Math.min(...backs.map((b) => contrast(over(b, c, a * alpha), b))),
          need: kind === 'icon' || large ? 3 : 4.5,
          px,
          family: s.fontFamily.replace(/["']/g, ''),
        });
      };

      for (const el of Array.from(document.querySelectorAll(`:is(${scope}), :is(${scope}) *`))) {
        const box = el.getBoundingClientRect();
        if (skip.some((sel) => el.closest(sel)) || box.width === 0 || box.height === 0) continue;
        if (getComputedStyle(el).visibility === 'hidden') continue;
        const own = Array.from(el.childNodes)
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.textContent!.trim())
          .join(' ')
          .trim();
        if (el instanceof HTMLInputElement) {
          if (el.matches(nonTextInputs)) continue;
          if (el.value) take(el, 'text', el.value);
          else if (el.placeholder) take(el, 'text', el.placeholder, '::placeholder');
        } else if (own) take(el, 'text', own);
        else if (el.matches('i.bi')) take(el, 'icon', '');
      }
      return { inks, unread, textCount };
    },
    [scope, options.skip ?? [], options.pictures ?? [], NON_TEXT_INPUTS] as const,
  );
}

/** The inks under the contrast they need, worst first, for a failure message. */
export const faintInks = (inks: Ink[]): string[] =>
  inks
    .filter((i) => i.ratio < i.need)
    .sort((a, b) => a.ratio - b.ratio)
    .map((i) => `${i.ratio.toFixed(2)}:1 (needs ${i.need}) ${i.what} "${i.text}" ${i.px} px`);

/** Unread pictures are findings too. Keep changing measurements out of the key. */
export async function findContrast(
  page: Page,
  scope: string,
  options: InkOptions & { minText?: number } = {},
): Promise<string[]> {
  const { inks, unread, textCount } = await readInk(page, scope, {
    ...options,
    skip: [':disabled', '[aria-disabled="true"]', '.sr-only', ...(options.skip ?? [])],
  });
  if (options.minText !== undefined && textCount < options.minText)
    throw new Error(`Measured text count ${textCount}, expected at least ${options.minText}`);
  return [
    ...faintInks(inks).map((message) => {
      const label = message.replace(/^[\d.]+:1 \(needs [\d.]+\) /, '').replace(/ [\d.]+ px$/, '');
      return label.replace(/\s+/g, ' ') + '\t' + message;
    }),
    ...unread.map((label) => label.replace(/\s+/g, ' ') + '\tunread'),
  ];
}
