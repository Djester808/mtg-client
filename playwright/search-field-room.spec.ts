import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { openRoute } from './support/open-route';
import { setLook } from './support/look';
import { settle } from './support/settle';
import { ROUTES } from './routes';

// MtgEngine#580, #591 and #583: the room a search field gives its own text. Three ways it ran out:
// home's Aa / \b / .* buttons were drawn over the placeholder and the typed text; the placeholders
// of the shared `app-search-input` were cut mid-letter; and that field drew in literal colours that
// high contrast never reached. Every field is measured on every project, at 100% and 200% text, in
// DejaVu Sans for both font tokens (the face CI draws), so a new field that copies an old
// arrangement fails too. Widths are canvas-measured against the input's own content box, not
// hard-coded, so a font or text size that changes the words changes the verdict.

const DEJAVU = "'DejaVu Sans', sans-serif";
/** Long enough to run under anything drawn over the field's right edge. */
const LONG_VALUE = 'Kodama of the West Tree and the Wandering Emperor '.repeat(3);

interface Host {
  name: string;
  route: string;
  /** The field this page must draw, so a selector that finds none cannot pass. */
  field: string;
  /**
   * The request every typed value sends once its debounce runs out, on a page that takes the
   * field away until the answer lands (the commanders list hides its filter row while it
   * reloads). The field is measured after that answer, not in the gap (MtgEngine#624).
   */
  reloads?: string;
}

const HOSTS: Host[] = [
  { name: 'home', route: 'home', field: 'app-home .search-input' },
  { name: 'community decks', route: 'forum', field: 'app-forum-list .si-input' },
  {
    name: 'commanders',
    route: 'commanders',
    field: 'app-commander-list .si-input',
    reloads: '**/api/commanders**',
  },
  { name: 'players', route: 'players', field: 'app-players-list .si-input' },
  { name: 'knowledge base', route: 'kb', field: 'app-kb .si-input' },
];

const open = (page: Page, context: BrowserContext, host: Host) =>
  openRoute(page, context, ROUTES.find((r) => r.id === host.route)!);

/**
 * The placeholder's width against the input's content box, and what is drawn over its right edge.
 * Read through the locator, which waits for the field: the commanders page draws it again after
 * a fill, and a bare querySelector in that gap found nothing (MtgEngine#624).
 */
function read(field: Locator) {
  return field.evaluate((input: HTMLInputElement) => {
    const style = getComputedStyle(input);
    const box = input.getBoundingClientRect();
    const px = (v: string) => parseFloat(v) || 0;
    const room =
      box.width -
      px(style.borderLeftWidth) -
      px(style.borderRightWidth) -
      px(style.paddingLeft) -
      px(style.paddingRight);
    const contentRight = box.right - px(style.borderRightWidth) - px(style.paddingRight);
    const canvas = document.createElement('canvas').getContext('2d')!;
    // The placeholder is drawn at weight 400, not the field's own.
    canvas.font = `400 ${style.fontSize} ${style.fontFamily}`;
    // Anything the field's own wrapper draws over its right half: the flags, the clear
    // button, a trailing count. One that sits in another row cannot cover the text.
    const wrap = input.closest('.si-wrap, .search-bar-wrap')!;
    const covers = Array.from(
      wrap.querySelectorAll<HTMLElement>('button, .si-trailing, .search-clear'),
    )
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(
        ({ r }) =>
          r.width > 0 &&
          r.left + r.width / 2 > box.left + box.width / 2 &&
          r.top < box.bottom &&
          r.bottom > box.top,
      )
      .map(({ el, r }) => ({ name: el.className || el.tagName, left: r.left }));
    return {
      placeholder: input.placeholder,
      text: canvas.measureText(input.placeholder).width,
      room,
      ellipsis: style.textOverflow === 'ellipsis',
      contentRight,
      covers,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

for (const host of HOSTS) {
  test(`${host.name}: the placeholder fits or ends in an ellipsis, and typed text stays clear of every button`, async ({
    page,
    context,
  }) => {
    await open(page, context, host);
    const input = page.locator(host.field);
    await expect(input).toBeVisible();
    /** Types a value and, on a page that reloads for a new one, waits for the answer. */
    const type = async (value: string) => {
      const changes = (await input.inputValue()) !== value;
      const answered = host.reloads && changes ? page.waitForResponse(host.reloads) : undefined;
      await input.fill(value);
      await answered;
    };
    for (const scale of [1, 2]) {
      await setLook(page, { font: DEJAVU, scale });
      await settle(page);
      const at = `${host.name} at ${scale * 100}%`;

      await type('');
      const empty = await read(input);
      if (scale === 1) {
        expect(
          empty.text,
          `"${empty.placeholder}" needs ${empty.text}px, the field has ${empty.room}px at ${at}`,
        ).toBeLessThanOrEqual(empty.room);
      } else {
        expect(
          empty.text <= empty.room || empty.ellipsis,
          `"${empty.placeholder}" needs ${empty.text}px of ${empty.room}px with no ellipsis at ${at}`,
        ).toBe(true);
      }

      // With a value typed the clear button joins the buttons the text must stay clear of.
      await type(LONG_VALUE);
      await settle(page);
      const typed = await read(input);
      expect(typed.covers.length, `buttons drawn over the field at ${at}`).toBeGreaterThan(0);
      for (const c of typed.covers) {
        expect(
          c.left,
          `${c.name} starts at ${c.left}, the text ends at ${typed.contentRight} at ${at}`,
        ).toBeGreaterThanOrEqual(typed.contentRight - 0.5);
      }
      expect(typed.overflow, `horizontal overflow at ${at}`).toBeLessThanOrEqual(0);
    }
  });
}

// #583: the field follows the colour tokens, so high contrast reaches it.
test('the shared search field draws its text, placeholder and glyph in the high-contrast tokens', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name === 'forced-colors', 'the system repaints every colour there');
  await open(page, context, HOSTS[1]);
  await page.evaluate(() => document.documentElement.classList.add('high-contrast'));
  // The field's border and colours ease over 200 ms; read them once they have arrived.
  await settle(page);
  const draw = await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>('app-forum-list .si-input')!;
    const icon = document.querySelector('app-forum-list .si-icon')!;
    return {
      text: getComputedStyle(input).color,
      placeholder: getComputedStyle(input, '::placeholder').color,
      glyph: getComputedStyle(icon).color,
      edge: getComputedStyle(input).borderTopColor,
    };
  });
  expect(draw.text, 'typed text').toBe('rgb(255, 255, 255)'); // --text-primary
  expect(draw.placeholder, 'placeholder').toBe('rgb(238, 238, 238)'); // --text-dim
  expect(draw.glyph, 'glyph').toBe('rgb(238, 238, 238)'); // --text-dim
  expect(draw.edge, 'edge').toBe('rgb(255, 255, 255)'); // --border-subtle
});

// #601 (the phone half): below $bp-phone home's flags are a row of their own under the field,
// so each is a tap target of at least 44 x 44, at 100% and 200% text, and the row stays on screen.
test('below the phone breakpoint every home flag is a 44 px tap target', async ({
  page,
  context,
}, info) => {
  test.skip(page.viewportSize()!.width >= 640, 'the flags sit inside the field above $bp-phone');
  await open(page, context, HOSTS[0]);
  for (const scale of [1, 2]) {
    await setLook(page, { font: DEJAVU, scale });
    await settle(page);
    const flags = await page.locator('app-home .search-flag-btn').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { name: el.textContent!.trim(), w: r.width, h: r.height, right: r.right };
      }),
    );
    expect(flags, `${info.project.name} at ${scale * 100}%`).toHaveLength(3);
    for (const f of flags) {
      expect(f.w, `${f.name} width at ${scale * 100}%`).toBeGreaterThanOrEqual(44);
      expect(f.h, `${f.name} height at ${scale * 100}%`).toBeGreaterThanOrEqual(44);
      expect(f.right, `${f.name} on screen`).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
  }
});
