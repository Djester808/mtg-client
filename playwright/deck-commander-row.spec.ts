import { type Page } from '@playwright/test';
import { deck100 } from './support/deck-100';
import { DECK } from './support/deck-layout-dialogs';
import { holdsStill } from './support/holds-still';
import {
  capture,
  expect,
  fonts,
  openRoute,
  resize,
  routeFixtures,
  settleLayout,
  test,
} from './support/kit';

const tale = 'The very long tale of two commanders and their unlikely allies';
const limit = 'W'.repeat(200);
const faces = ['Esika, God of the Tree // The Prismatic Bridge'];
const partners = [
  'Atraxa, Grand Unifier of the Praetors // The Other Side',
  'Thrasios, Triton Hero of the Deep Sea // Reverse',
];
const short = ['Isamaru'];
const ring = ['Sol Ring'];
const word = ['Asmoranomardicadaistinaculd'];
const fronts = [
  'Atraxa, Grand Unifier // The Grand Archive of Forgotten Ink',
  'Thrasios, Triton Hero // The Deep Blue Sea',
];

async function row(page: Page) {
  return page.locator('.detail-header').evaluate((header) => {
    const box = (selector: string) => header.querySelector(selector)!.getBoundingClientRect();
    const id = box('.deck-identity');
    const tags = box('.deck-tag-summary');
    const buttons = Array.from(header.querySelectorAll('.deck-controls button'));
    const rects = buttons.map((b) => b.getBoundingClientRect());
    const first = rects[0];
    const faults: string[] = [];
    if (rects.length !== 5) faults.push('action count');
    rects.forEach((r, i) => {
      if (r.top !== first.top || r.height !== first.height || r.height < 36)
        faults.push('row ' + i);
      if (i && r.left - rects[i - 1].right !== 8) faults.push('gap ' + i);
      if (r.left < 0 || r.right > innerWidth) faults.push('outside ' + i);
    });
    if (id.bottom > first.top && first.left - id.right < 12) faults.push('title overlaps actions');
    if (tags.right > id.right || box('.rename-btn').right > id.right)
      faults.push('outside identity');
    const chips = Array.from(header.querySelectorAll('.deck-tag-summary > span:not(.is-spare)'));
    if (!chips.length || chips.some((c) => c.getBoundingClientRect().right > tags.right))
      faults.push('tags');
    for (const el of [...buttons, ...chips, header.querySelector('.header-name')!]) {
      const r = el.getBoundingClientRect();
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        if (
          !t.textContent?.trim() ||
          t.parentElement!.closest('.sr-only') ||
          getComputedStyle(t.parentElement!).visibility !== 'visible'
        )
          continue;
        const range = document.createRange();
        range.selectNodeContents(t);
        if (
          Array.from(range.getClientRects()).some(
            (line) =>
              line.left < r.left - 0.5 ||
              line.right > r.right + 0.5 ||
              line.top < r.top - 0.5 ||
              line.bottom > r.bottom + 0.5,
          )
        )
          faults.push('cut ' + t.textContent);
      }
    }
    const visible = header.querySelector('.deck-cmdr-name:not([hidden])')!;
    return {
      faults,
      label: visible.checkVisibility({ checkVisibilityCSS: true })
        ? visible.textContent!.trim()
        : '',
      chips: chips.map((c) => c.textContent!.trim()),
      geometry: [id, tags, ...rects].map((r) => [r.x, r.y, r.width, r.height]),
      board: document.querySelector('.detail-body')!.getBoundingClientRect().top,
      height: header.getBoundingClientRect().height,
    };
  });
}

// Paired extremes, plus the reviewer's exact resize and rename examples.
for (const [width, count, name, names, face, scale] of [
  [1280, 0, 'Elf', short, 'system', 1],
  [1280, 8, limit, word, 'dejavu', 2],
  [1600, 0, tale, faces, 'system', 1],
  [1600, 8, tale, faces, 'system', 1],
  [1600, 30, tale, faces, 'system', 1],
  [1600, 30, limit, partners, 'dejavu', 1],
  [1600, 1, tale, faces, 'system', 2],
  [1920, 30, 'Elf', faces, 'system', 1],
  [1920, 0, 'Layout check', ring, 'dejavu', 1],
  [1920, 8, tale, partners, 'dejavu', 1],
  [1920, 1, 'Elf', fronts, 'dejavu', 2],
  [2560, 30, limit, word, 'system', 1],
  [2560, 0, 'Elf', short, 'dejavu', 2],
] as const) {
  const key = [width, count, name.length, face, scale].join('-');
  test('commander row ' + key, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'desktop-1280');
    test.slow();
    const deck = deck100();
    deck.cards.forEach(({ cardDetails, oracleId }, i) => {
      cardDetails['cardId'] = oracleId;
      if (names[i]) cardDetails['name'] = names[i];
    });
    const tags = Array.from({ length: count }, (_, i) => 'Budget ' + i);
    await fonts(page, face);
    await routeFixtures(page);
    await page.route('**/api/decks/' + deck.id, (r) => {
      expect(r.request().method()).toBe('GET');
      return r.fulfill({
        json: {
          ...deck,
          name,
          tags,
          format: 'commander',
          commanderOracleId: deck.cards[0].oracleId,
          secondaryCommanderOracleId: names.length === 2 ? deck.cards[1].oracleId : null,
        },
      });
    });
    const size = (w: number) => resize(page, { width: w, height: 900 });
    await size(width);
    // Apply double text before the first deck render (saved preferences stop at 160%).
    await page.addInitScript(() => {
      const frames = new Set<string>();
      Object.assign(window, { headerFrames: frames });
      const frame = () => {
        // From the deck's arrival on: its unseen stand-in has the button too (MtgEngine#1194).
        const cmdr = document.querySelector('.detail-header:not(.is-awaited) .tool-btn--cmdr');
        if (cmdr && document.fonts.status === 'loaded') {
          const rect = cmdr.getBoundingClientRect();
          frames.add(
            JSON.stringify([
              rect.x,
              rect.width,
              document.querySelector('.detail-body')?.getBoundingClientRect().top,
            ]),
          );
        }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    if (scale === 2)
      await page.route('**/api/decks/' + deck.id, async (r) => {
        await page.evaluate(() => {
          document.documentElement.style.setProperty('--text-scale', '2');
          document.documentElement.toggleAttribute('data-large-text', true);
        });
        await r.fallback();
      });
    await openRoute(page, context, {
      id: 'deck',
      path: DECK,
      ready: '.deck-status-btn',
      signedIn: true,
    });
    await settleLayout(page);
    const baseline = await row(page);
    const header = page.locator('.detail-header');
    const cmdr = header.locator('.tool-btn--cmdr');
    const accessible = 'Commander: ' + names.join(' + ');
    await expect(cmdr).toHaveAccessibleName(accessible);
    await expect(cmdr).toHaveAccessibleDescription('');
    await expect(cmdr.locator('[aria-hidden="true"][title]')).toHaveAttribute('title', accessible);
    await capture(page, key, header);
    expect
      .soft(
        await page.evaluate(() =>
          Array.from((window as unknown as { headerFrames: Set<string> }).headerFrames),
        ),
        'load',
      )
      .toHaveLength(1);
    expect.soft(baseline.faults, key).toEqual([]);
    if (names === short) expect.soft(baseline.label).toBe('Isamaru');
    if (names === ring) {
      expect(baseline.label).toBe('Sol Ring');
      expect(
        await cmdr.locator('.deck-cmdr-name:visible').evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getClientRects().length;
        }),
      ).toBe(1);
    }
    if (width === 1600 && scale === 2) expect.soft(baseline.label).toBe('Esika, God of the Tree');
    if (names === fronts)
      expect.soft(baseline.label).toBe('Atraxa, Grand Unifier + Thrasios, Triton Hero');
    if (width === 1920 && name === 'Elf' && count === 30) {
      // Even the wider CI face must fill the space instead of stopping after five tags.
      expect.soft(baseline.chips.length).toBeGreaterThan(5);
      expect.soft(baseline.label).toBe(faces[0]);
    }
    for (const from of new Set([
      1280,
      1600,
      2560,
      width === 1280 ? 1100 : width === 2560 ? 2800 : width,
    ])) {
      if (from === width) continue;
      await size(from);
      await settleLayout(page);
      await size(width);
      await settleLayout(page);
      expect.soft(await row(page), 'from ' + from).toEqual(baseline);
    }
    await page.locator('.rename-btn').focus();
    await page.keyboard.press('Enter');
    const field = page.locator('.rename-input');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(name);
    await expect(field).toHaveAttribute('maxlength', '200');
    expect((await field.boundingBox())!.width).toBe(baseline.geometry[0][2]);
    await settleLayout(page);
    await capture(page, key + '-rename', header);
    expect.soft(await row(page), 'rename').toEqual(baseline);
    await page.keyboard.press('Escape');
    await settleLayout(page);
    expect.soft(await row(page), 'cancel').toEqual(baseline);
    for (const [press, panel] of [
      ['.tool-btn--cmdr', '.cp-panel'],
      ['.deck-insights-btn', 'app-deck-insights'],
    ]) {
      const visible = '.side-panel.is-open ' + panel;
      await holdsStill(page, { press, visible });
      expect.soft(await row(page), panel).toEqual(baseline);
      await holdsStill(page, { press: '.side-panel-close', gone: visible });
      expect.soft(await row(page), 'close ' + panel).toEqual(baseline);
    }
  });
}
