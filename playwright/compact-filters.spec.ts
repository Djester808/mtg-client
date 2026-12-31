import type { Locator } from '@playwright/test';
import {
  capture,
  ctlHeight,
  expect,
  fonts,
  noHorizontalScroll,
  openScreen,
  resize,
  sweep,
  settleLayout,
  test,
  textScale,
} from './support/kit';
import binder from './fixtures/collection-detail.json';

const one = {
  types: ['Instant'],
  tags: [],
  colors: ['R'],
  cmc: ['1'],
  rarities: ['uncommon'],
  finish: ['nonfoil'],
  condition: [],
  language: ['en'],
  set: [{ code: 'm11', name: 'Magic 2011' }],
  location: [],
  hasNoLocation: true,
  duplicatesOnly: false,
  // As the server does (CollectionFilterIndex): every filter all owned copies agree on. It
  // never names `location` while a card has none.
  uniform: ['types', 'colors', 'cmc', 'rarities', 'finish', 'language', 'set'],
};
const small = {
  ...one,
  uniform: ['finish', 'condition', 'language'],
  types: ['Land', 'Creature', 'Instant'],
  colors: ['G', 'W'],
  cmc: ['1', '3'],
  rarities: ['common', 'rare'],
  condition: ['NM'],
  set: [...one.set, { code: 'und', name: 'Unsanctioned' }],
};
const large = {
  ...small,
  types: [...small.types, 'Sorcery', 'Artifact', 'Enchantment', 'Planeswalker', 'Battle'],
  colors: [...'WUBRGCM'],
  cmc: [...'0123456', '7+'],
  rarities: ['common', 'uncommon', 'rare', 'mythic', 'special', 'bonus'],
  finish: ['nonfoil', 'foil', 'etched'],
  condition: ['NM', 'LP', 'MP', 'HP', 'DMG'],
  language: ['en', 'ja', 'de'],
  duplicatesOnly: true,
  set: Array.from({ length: 60 }, (_, i) => ({
    code: 's' + i,
    name: i === 59 ? 'Adventures in the Forgotten Realms Commander' : 'Edition ' + i,
  })),
  location: [{ id: 'box', name: 'Archive shelf by the far north window 02' }],
  tags: Array.from({ length: 8 }, (_, i) => 'Trade ' + i),
  uniform: [] as string[],
};

const binderChoices = {
  ...one,
  types: ['Creature', 'Other'],
  colors: ['B', 'G', 'C', 'M'],
  cmc: ['0', '4'],
  rarities: ['common', 'rare'],
  set: [
    { code: 'und', name: 'Unsanctioned' },
    { code: 'tund', name: 'Unsanctioned Tokens' },
  ],
  uniform: ['finish', 'language'],
};
const endpoint = '**/api/collections/' + binder.id + '/filter-choices';

for (const failed of [false, true]) {
  test(
    'first opening with ' + (failed ? 'failed' : 'slow') + ' choices',
    async ({ page, context }) => {
      await fonts(page, 'dejavu');
      // Room is held only for a binder of more than one page.
      await page.route('**/api/collections/*/query', (r) =>
        r.fulfill({
          json: {
            ...binder,
            pageData: {
              ...binder.pageData,
              total: 300,
              matchingCopies: 300,
              totalRows: 300,
              valuation: { ...binder.pageData.valuation, copies: 300 },
            },
          },
        }),
      );
      await openScreen(page, context, 'binder');
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      await page.route(endpoint, async (route) => {
        expect(route.request().method()).toBe('POST');
        expect(route.request().postDataJSON()).toEqual({ tagPrefix: '' });
        await gate;
        await route.fulfill(failed ? { status: 503, json: {} } : { json: binderChoices });
      });
      const panel = page.locator('.binder-panel');
      await page.locator('.filters-trigger:visible').first().click();
      await settleLayout(page);
      const read = () =>
        panel.evaluate((el: HTMLElement) => ({
          height: el.offsetHeight,
          rows: Array.from(
            el.querySelectorAll('.facet'),
            (row) => row.querySelector('span')!.textContent,
          ),
          status: el.querySelector('.choices-status')?.textContent?.trim(),
        }));
      const start = await read();
      await capture(page, 'pending-' + (failed ? 'failure' : 'success'));
      const samples = [start];
      for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        samples.push(await read());
      }
      release();
      await expect(panel.locator(failed ? '.choices-status button' : '.same')).toBeVisible();
      await settleLayout(page);
      const end = await read();
      await capture(page, failed ? 'failed' : 'ready');
      expect.soft(samples.every((sample) => sample.height === start.height)).toBe(true);
      expect.soft(samples.map((sample) => sample.rows)).toEqual([[], [], [], []]);
      expect.soft(start.status).toBe('Loading choices…');
      // The answer never grows the panel; how much of the held room it gives back depends on
      // its content (MtgEngine#1083). A failure brings the full form: it may grow, but never
      // scroll while the screen has room.
      if (!failed)
        expect.soft(end.height, JSON.stringify({ start, end })).toBeLessThanOrEqual(start.height);
      else if (page.viewportSize()!.width >= 640 && page.viewportSize()!.height >= 640)
        expect.soft(await panel.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
      expect(end.rows).toEqual(
        failed
          ? ['Type', 'Color', 'Mana value', 'Rarity', 'Finish', 'Condition', 'More']
          : ['Type', 'Color', 'Mana value', 'Rarity', 'More'],
      );
      if (failed) await expect(panel.getByRole('button', { name: 'Try again' })).toBeInViewport();
      await expect(panel.locator('.done')).toBeFocused();
    },
  );
}

// The panel was as wide as "Loading choices…" and widened with the answer, so Done moved from
// under a finger already on its way to it (MtgEngine#1083). Across, it stays at every size.
// Down, it stays where the panel hangs from its button with room to spare: a phone's sheet
// grows from the bottom and a short window lifts a tall panel, so there Done follows the
// loaded panel's height.
for (const [name, answer] of [
  ['many filters', large],
  ['one card’s filters', one],
] as const)
  test(`Done stays put while ${name} load`, async ({ page, context }) => {
    await fonts(page, 'dejavu');
    // Room for the height is held only for a binder of more than one page.
    await page.route('**/api/collections/*/query', (r) =>
      r.fulfill({
        json: {
          ...binder,
          pageData: {
            ...binder.pageData,
            total: 300,
            matchingCopies: 300,
            totalRows: 300,
            valuation: { ...binder.pageData.valuation, copies: 300 },
          },
        },
      }),
    );
    await openScreen(page, context, 'binder');
    const panel = page.locator('.binder-panel');
    const trigger = page.locator('.filters-trigger:visible').first();
    for (const size of [
      { width: 375, height: 667 },
      { width: 667, height: 375 },
      { width: 744, height: 1133 },
      { width: 1280, height: 800 },
    ]) {
      await resize(page, size);
      // Each size opens a fresh page, so the choices are asked for again.
      await page.unroute(endpoint);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      await page.route(endpoint, async (route) => {
        await gate;
        await route.fulfill({ json: answer });
      });
      await page.reload();
      await trigger.click();
      await expect(panel.locator('.choices-status')).toHaveText('Loading choices…');
      await settleLayout(page);
      const loading = (await panel.locator('.done').boundingBox())!;
      release();
      await expect(panel.locator('.choices-status')).toHaveCount(0);
      await settleLayout(page);
      const loaded = (await panel.locator('.done').boundingBox())!;
      const where = `${size.width}x${size.height}`;
      await capture(page, `1083-loaded-${where}`);
      expect.soft(Math.abs(loaded.x - loading.x), `${where}: across`).toBeLessThanOrEqual(1);
      if (size.width >= 640 && size.height >= 640)
        expect.soft(Math.abs(loaded.y - loading.y), `${where}: down`).toBeLessThanOrEqual(1);
      else console.log(`${where}: Done moved ${Math.round(loaded.y - loading.y)} down`);
      // A touch screen keeps a shade over the page while the panel is open.
      await panel.locator('.done').click();
      await expect(panel).toBeHidden();
    }
  });

// The room held for "Loading choices…" stayed after the answer: a large binder with one shared
// line opened a panel 616 x 414 with nothing under it (MtgEngine#1083).
test('a loaded panel is only as large as what it holds', async ({ page, context }) => {
  await fonts(page, 'dejavu');
  await page.route('**/api/collections/*/query', (r) =>
    r.fulfill({
      json: {
        ...binder,
        pageData: {
          ...binder.pageData,
          total: 300,
          matchingCopies: 300,
          totalRows: 300,
          valuation: { ...binder.pageData.valuation, copies: 300 },
        },
      },
    }),
  );
  await openScreen(page, context, 'binder');
  await page.route(endpoint, (r) => r.fulfill({ json: one }));
  await resize(page, { width: 1280, height: 800 });
  const panel = page.locator('.binder-panel');
  await page.locator('.filters-trigger:visible').first().click();
  await expect(panel.locator('.same')).toBeVisible();
  await settleLayout(page);
  const box = (await panel.boundingBox())!;
  const last = (await panel.locator('.same').boundingBox())!;
  // The panel's own 16 px inset and its border stand under the last line.
  expect(box.y + box.height - last.y - last.height).toBeLessThanOrEqual(18);
  expect(box.width).toBeCloseTo(360, 0);
});

for (const backwards of [true, false]) {
  test('panel boundary ' + (backwards ? 'Shift+Tab' : 'Tab'), async ({ page, context }) => {
    await openScreen(page, context, 'binder');
    await page.route(endpoint, (route) => route.fulfill({ json: binderChoices }));
    const phone = page.viewportSize()!.width < 640;
    const trigger = page.locator('.filters-trigger:visible').first();
    await trigger.press('Enter');
    const panel = page.locator('.binder-panel');
    await expect(panel.locator('.same')).toBeVisible();
    const first = panel.locator('.done');
    const last = panel.locator('button:visible').last();
    await expect(first).toBeFocused();
    if (!backwards) await last.focus();
    await page.keyboard.press(backwards ? 'Shift+Tab' : 'Tab');
    const target = phone
      ? backwards
        ? last
        : first
      : backwards
        ? trigger
        : page.locator('.view-trigger:visible').first();
    await expect(target).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', String(phone));
    await expect(panel).toBeVisible({ visible: phone });
    await settleLayout(page);
    expect(
      await target.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
        );
      }),
    ).toBe(true);
  });
}

// A typed tag renamed its button, which wrapped to the next line and left the list behind.
for (const [width, height] of [
  [1280, 800],
  [667, 600],
]) {
  test(`typing keeps the Tag list on its button, ${width} wide`, async ({ page, context }) => {
    await resize(page, { width, height });
    await openScreen(page, context, 'binder');
    await page.route('**/api/collections/*/filter-choices', (r) =>
      r.fulfill({
        json: r.request().postDataJSON().tagPrefix ? { ...large, tags: ['For trade'] } : large,
      }),
    );
    const panel = page.locator('.binder-panel');
    await page.locator('.filters-trigger:visible').first().click();
    const button = panel.locator('.tag-field button').first();
    await button.click();
    const list = panel.locator('.asm-menu section');
    const place = async () => {
      const at = (await button.boundingBox())!;
      const box = (await list.boundingBox())!;
      const gap = Math.min(Math.abs(at.y - box.y - box.height), Math.abs(box.y - at.y - at.height));
      return { gap: Math.round(gap), left: Math.round(box.x - at.x) };
    };
    await settleLayout(page);
    const before = await place();
    expect(before.gap).toBe(6);
    await list.getByRole('combobox', { name: 'Exact tag' }).pressSequentially('For trade');
    await expect(list.getByRole('option', { name: 'For trade' })).toBeVisible();
    await settleLayout(page);
    await capture(page, `tag-typed-${width}`);
    await expect.poll(place).toEqual(before);
    // The button takes the chosen tag once the list has gone.
    await page.keyboard.press('Escape');
    await expect(button).toHaveText('Tag For trade');
  });
}

for (const layer of ['Filters', 'Set', 'Tag']) {
  test('touch dismisses only ' + layer, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'se-375');
    // Singleton facets stay selectable, so allow enough height to expose Add cards.
    if (layer === 'Filters') await resize(page, { width: 375, height: 900 });
    await openScreen(page, context, 'binder');
    const choices = layer === 'Filters' ? one : { ...small, tags: ['Trade'] };
    await page.route('**/api/collections/*/filter-choices', (r) => r.fulfill({ json: choices }));
    const panel = page.locator('.binder-panel');
    const trigger = page.locator('.filters-trigger:visible').first();
    await trigger.tap();
    await expect(panel.locator('.same')).toBeVisible();
    const nested = layer !== 'Filters';
    const button = nested
      ? panel.locator(layer === 'Tag' ? '.tag-field button' : '.set-filter-menu button')
      : trigger;
    if (nested) await button.tap();
    const sheet = nested ? panel.locator('.asm-menu section') : panel;
    await settleLayout(page);
    // The Tag sheet is tall enough to cover the chips: Done is what stays above it.
    const behind =
      layer === 'Filters'
        ? page.locator('.add-btn:visible').first()
        : panel.locator(layer === 'Tag' ? '.done' : '[data-chips=cmc] button').first();
    const target = (await behind.boundingBox())!;
    const y = target.y + target.height / 2;
    expect(y).toBeLessThan((await sheet.boundingBox())!.y);
    expect(y).toBeGreaterThan(0);
    await page.touchscreen.tap(target.x + target.width / 2, y);
    await expect(sheet).toBeHidden();
    if (layer !== 'Tag')
      await expect(behind).toHaveAttribute(nested ? 'aria-pressed' : 'aria-expanded', 'false');
    await expect(button).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', String(nested));
  });
}

// A short screen scrolls the panel: by touch on a phone on its side, by wheel on a computer.
test('the Tag list stays with its button when the panel scrolls', async ({ page, context }) => {
  const phone = page.viewportSize()!.width < 640;
  await resize(page, phone ? { width: 667, height: 375 } : { width: 1280, height: 330 });
  await openScreen(page, context, 'binder');
  await page.route('**/api/collections/*/filter-choices', (r) =>
    r.fulfill({ json: { ...large, location: [] } }),
  );
  const panel = page.locator('.binder-panel');
  await page.locator('.filters-trigger:visible').first().click();
  const button = panel.locator('.tag-field button').first();
  // Mid-panel, so a small scroll keeps it in view.
  await button.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await button.click();
  const list = panel.locator('.asm-menu section');
  await list.getByRole('combobox', { name: 'Exact tag' }).focus();
  const gap = async () => {
    const at = (await button.boundingBox())!;
    const box = (await list.boundingBox())!;
    return Math.round(
      Math.min(Math.abs(at.y - box.y - box.height), Math.abs(box.y - at.y - at.height)),
    );
  };
  await settleLayout(page);
  const top = (await button.boundingBox())!.y;
  await panel.evaluate((el) => el.scrollBy(0, -20));
  await expect.poll(async () => (await button.boundingBox())!.y).toBeCloseTo(top + 20, 0);
  await expect.poll(gap).toBe(6);
  await capture(page, 'tag-scrolled');
  // Out of the panel's view there is nothing to hang from.
  await panel.evaluate((el) => (el.scrollTop = 0));
  await expect(list).toBeHidden();
});

// A press on text takes focus to the nearest box that can hold it. Without one in the panel
// that was the card grid behind it, and the panel closed.
test('a press on a row name keeps Filters open', async ({ page, context }, info) => {
  await openScreen(page, context, 'binder');
  await page.route('**/api/collections/*/filter-choices', (r) => r.fulfill({ json: small }));
  const panel = page.locator('.binder-panel');
  const trigger = page.locator('.filters-trigger:visible').first();
  await trigger.click();
  const label = panel.getByText('Mana value', { exact: true });
  await expect(label).toBeVisible();
  if (info.project.use.hasTouch) await label.tap();
  else await label.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(panel).toBeVisible();
});

// The Finish name stood in the panel's 96 px label column, 60 px from its own buttons.
test('keeps the Finish name beside its buttons', async ({ page, context }) => {
  test.skip(page.viewportSize()!.width < 640, 'a phone puts each name over its buttons');
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  await page.route('**/api/collections/*/filter-choices', (r) =>
    r.fulfill({
      json: {
        ...large,
        rarities: ['common', 'uncommon', 'rare', 'mythic'],
        set: small.set,
      },
    }),
  );
  await page.locator('.filters-trigger:visible').first().click();
  const panel = page.locator('.binder-panel');
  await expect(panel.locator('[data-chips=finish]')).toBeVisible();
  await settleLayout(page);
  const read = () =>
    panel.evaluate((root) => {
      const chips = root.querySelector('[data-chips=finish]')!;
      const name = chips.parentElement!.querySelector('span')!;
      const words = document.createRange();
      words.selectNodeContents(name);
      const rarity = root.querySelector('[data-chips=rarities]')!.getBoundingClientRect();
      return {
        gap: chips.getBoundingClientRect().left - words.getBoundingClientRect().right,
        sameRow: chips.getBoundingClientRect().top === rarity.top,
        inset: chips.getBoundingClientRect().left - rarity.left,
      };
    });
  const row = await read();
  if (row.sameRow) expect(row.gap).toBeLessThanOrEqual(16);
  else expect(row.inset).toBe(0);
  if (page.viewportSize()!.width >= 1280) expect(row.sameRow).toBe(true);
  await capture(page, 'finish-beside');
  // Larger text puts Finish on its own line, back in the column of the other rows.
  await textScale(page, 2);
  await settleLayout(page);
  const large200 = await read();
  if (!large200.sameRow) expect(large200.inset).toBe(0);
});

async function checkRows(
  panel: Locator,
  phone: boolean,
  touch: boolean,
  scale: number,
  where: string,
) {
  const measure = await panel.evaluate((root) => {
    const el = (s: string) => root.querySelector<HTMLElement>(s)!;
    const box = (s: string) => el(s).getBoundingClientRect();
    const border = (s: string) => getComputedStyle(el(s)).borderTopColor;
    const mana = Array.from(root.querySelectorAll('[data-chips=cmc] button'), (b) =>
      b.getBoundingClientRect(),
    );
    return {
      label: box('.colors span'),
      finish: box('[data-chips=finish]'),
      rarityRow: box('[data-chips=rarities]'),
      last: box('.color-chip:last-child'),
      pip: box('.color-chip'),
      disc: box('.color-chip .ms'),
      gap: box('.color-chip + .color-chip').left - box('.color-chip').right,
      colors: box('[data-chips=colors]'),
      mode: box('[role=radiogroup]'),
      note: box('app-color-mode small'),
      line: parseFloat(getComputedStyle(el('app-color-mode small')).lineHeight),
      mana,
      row: box('[data-chips=cmc]'),
      rarity: border('.rarity-badge'),
      chip: border('[data-chips=types] button'),
      title: box('header strong'),
      done: box('header .done'),
      clear: box('header .clear'),
      count: box('header [role=status]'),
      header: box('header'),
    };
  });
  const { pip, disc, colors, mode, note, mana, row, title, done, clear, count, header } = measure;
  const check = (n: number) => expect.soft(n, where);
  expect.soft(measure.rarity, where).toBe(measure.chip);
  check(measure.gap).toBeCloseTo(phone && row.width < 320 ? 0 : 2, 0);
  if (!phone) {
    const { label, finish, rarityRow } = measure;
    check(label.y + label.height / 2).toBeCloseTo(pip.y + pip.height / 2, 0);
    if (finish.y > rarityRow.y) check(finish.x).toBeCloseTo(rarityRow.x, 0);
  }
  const size = phone || touch ? 44 : 36;
  check(pip.width).toBe(Math.max(size, 20 * scale));
  check(pip.height).toBe(pip.width);
  check(disc.width).toBeCloseTo(Math.min(pip.width - 4, (size === 36 ? 24 : 32) * scale), 0);
  check(note.left).toBeCloseTo(colors.left, 0);
  if (phone) {
    check(pip.left).toBeGreaterThanOrEqual(0);
    check(measure.last.right).toBeLessThanOrEqual(row.right + row.left);
    check(measure.last.y).toBe(pip.y);
    check(mode.width).toBeCloseTo(row.width, 0);
    check(mode.top).toBeGreaterThanOrEqual(colors.bottom);
    if (scale === 2) {
      check(title.bottom).toBeLessThanOrEqual(done.bottom);
      check(Math.abs(count.y + count.height / 2 - clear.y - clear.height / 2)).toBeLessThan(1);
      check(header.height).toBeLessThanOrEqual(128);
    }
  } else if (scale === 1) {
    check(mode.width).toBeGreaterThanOrEqual(210);
    check(mode.width).toBeLessThanOrEqual(260);
    if (!touch) {
      check(mode.left).toBeGreaterThan(colors.right);
      check(Math.abs(mode.y + mode.height / 2 - pip.y - pip.height / 2)).toBeLessThan(1);
    }
    check(note.height).toBeCloseTo(measure.line, 0);
  } else {
    check(mode.top).toBeGreaterThanOrEqual(colors.bottom);
    check(mode.width).toBeCloseTo(row.width, 0);
  }
  expect(mana).toHaveLength(8);
  if (phone) {
    const columns = scale === 1 && row.width >= 330 ? 8 : 4;
    check(new Set(mana.map((b) => b.y)).size).toBe(8 / columns);
    for (const b of mana) {
      check(b.width).toBeCloseTo((row.width - 6 * (columns - 1)) / columns, 0);
      check(b.height).toBe(44);
    }
  }
}

async function checkWords(panel: Locator, location: Locator, large: boolean, where: string) {
  // The shared dropdown gives a wrapped choice more room only at large text.
  await expect.soft(location).toHaveCSS('padding-top', large ? '4px' : '1px');
  await expect.soft(location).toHaveCSS('padding-bottom', large ? '4px' : '1px');
  const label = location.locator('.asm-label');
  await expect.soft(label).toHaveCSS('text-align', /left|start/);
  // The name and the value share one line of text; a long value wraps between words only.
  const broken = await panel.locator('.asm-label').evaluateAll((labels) =>
    labels.flatMap((label) => {
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      const cut: string[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const word of node.textContent!.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          if (range.getClientRects().length > 1) cut.push(word[0]);
        }
      }
      return cut;
    }),
  );
  expect.soft(broken, where).toEqual([]);
}

// Two colors make the narrowest color row, the case that left blank space around the modes.
test('keeps the color modes close to two colors', async ({ page, context }, info) => {
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  await page.route('**/api/collections/*/filter-choices', (r) => r.fulfill({ json: small }));
  await page.locator('.filters-trigger:visible').first().click();
  const panel = page.getByRole('dialog', { name: 'Filters' });
  await panel.getByRole('button', { name: 'Green', exact: true }).click();
  await settleLayout(page);
  const space = await panel.evaluate((root) => {
    const box = (s: string) => root.querySelector(s)!.getBoundingClientRect();
    const colors = box('[data-chips=colors]');
    const mode = box('app-color-mode [role=radiogroup]');
    const note = box('app-color-mode small');
    const next = box('[data-chips=cmc]');
    return {
      above: mode.top > colors.bottom ? mode.top - colors.bottom : 0,
      below: next.top - note.bottom,
    };
  });
  // A 6 px gap, then the next row's 10 px gap and, on a phone, its label.
  expect.soft(space.above).toBeLessThanOrEqual(8);
  expect
    .soft(space.below)
    .toBeLessThanOrEqual((info.project.use.viewport?.width ?? 0) < 640 ? 34 : 16);
});

for (const [count, choices] of [
  [1, one],
  [
    3,
    {
      ...small,
      types: ['Creature'],
      condition: [],
      tags: ['Trade 1'],
      uniform: ['types', 'finish', 'language'],
    },
  ],
  [48, { ...small, tags: ['Trade 1'] }],
  [12480, large],
] as const) {
  test('compact Filters for ' + count + ' cards', async ({ page, context }, info) => {
    test.setTimeout(240000);
    await fonts(page, 'dejavu');
    const cards = Array.from({ length: count }, (_, i) => {
      const base = binder.cards[i % 2];
      const colors = i % 2 ? ['G'] : ['W'];
      const tags = choices.tags.length ? [choices.tags[i % choices.tags.length]] : [];
      const set = choices.set[i % choices.set.length];
      return {
        ...base,
        id: 'b84ec361-ad1e-4f8c-95cc-' + String(i).padStart(12, '0'),
        tags,
        finishData: { nonfoil: { ...base.finishData.nonfoil, tags } },
        locationId: i % 3 ? 'box' : null,
        cardDetails: { ...base.cardDetails, colors, colorIdentity: colors, setCode: set.code },
      };
    });
    const queries: string[][] = [];
    await page.route('**/api/collections/*/query', (r) => {
      const {
        colors = [],
        colorMode,
        tag,
        location,
        page: index,
        pageSize,
      } = r.request().postDataJSON();
      if (colors.length)
        expect({ colors, colorMode }).toEqual({ colors: ['G'], colorMode: 'includes' });
      queries.push(colors);
      const matching = cards.filter(
        (c) =>
          colors.every((color: string) => c.cardDetails.colors.includes(color)) &&
          (!tag || c.tags.includes(tag)) &&
          (!location || location === c.locationId),
      );
      const total = matching.length;
      const start = (index - 1) * pageSize;
      return r.fulfill({
        json: {
          ...binder,
          cards: matching.slice(start, start + pageSize),
          pageData: {
            ...binder.pageData,
            page: index,
            pageSize,
            total,
            matchingCopies: total,
            totalRows: count,
            valuation: { ...binder.pageData.valuation, copies: count },
          },
        },
      });
    });
    await openScreen(page, context, 'binder');
    await page.route('**/api/collections/*/filter-choices', (r) => {
      const body = r.request().postDataJSON();
      expect(r.request().method()).toBe('POST');
      if (body.tagPrefix) {
        expect(body).toEqual({ tagPrefix: 'Trade 1' });
        return r.fulfill({ status: 503, json: {} });
      }
      expect(body).toEqual({ tagPrefix: '' });
      return r.fulfill({ json: { ...choices, tags: choices.tags.slice(0, 8) } });
    });
    const trigger = page.locator('.filters-trigger:visible').first();
    const panel = page.getByRole('dialog', { name: 'Filters' });
    const widths =
      info.project.name === 'desktop-1280'
        ? [
            { width: 768, height: 1024 },
            { width: 1280, height: 800 },
            { width: 1920, height: 1080 },
          ]
        : info.project.name === 'se-375'
          ? [
              { width: 320, height: 568 },
              { width: 375, height: 667 },
              { width: 667, height: 375 },
            ]
          : [page.viewportSize()!];
    await sweep(page, {
      widths,
      scales: [1, 2],
      each: async ({ width, height, scale = 1, where }) => {
        await trigger.click();
        await expect(panel).toBeVisible();
        await expect(panel.locator('header [role=status]')).toContainText(
          count.toLocaleString('en-US'),
        );
        // One card: every filter has one value, so the panel names them and offers none.
        await expect(panel.locator('[data-chips=types] button')).toHaveCount(
          choices.uniform.includes('types') ? 0 : choices.types.length,
        );
        if (count === 1) await expect(panel.locator('.facets')).toBeHidden();
        const name = [count, width, height, scale].join('-');
        await settleLayout(page);
        const status = panel.locator('header [role=status]');
        const first = page.locator('[data-tile-key]').first();
        const initialId = 'b84ec361-ad1e-4f8c-95cc-000000000000';
        if (width >= 1280) {
          const field = page.locator('app-binder-search input:visible').first();
          // The panel ends where the widest one from the field would, so Done holds its place
          // (MtgEngine#1083). A narrow panel starts further right.
          const at = (await panel.boundingBox())!;
          expect.soft(at.x + at.width, where).toBeCloseTo((await field.boundingBox())!.x + 616, 0);
        }
        if (count > 1) {
          await capture(page, 'open-' + name);
          await expect(first).toHaveAttribute('data-tile-key', initialId);
          await panel.getByRole('button', { name: 'Green', exact: true }).click();
          await expect(status).toHaveText(
            Math.floor(count / 2).toLocaleString('en-US') +
              ' of ' +
              count.toLocaleString('en-US') +
              ' cards',
            { timeout: 8000 },
          );
          expect(queries.at(-1)).toEqual(['G']);
          await expect(first).toHaveAttribute(
            'data-tile-key',
            'b84ec361-ad1e-4f8c-95cc-000000000001',
          );
        }
        await settleLayout(page);
        await capture(page, (count === 1 ? 'open-' : 'green-') + name);
        await noHorizontalScroll(page, where);
        const box = await panel.evaluate((el) => ({
          w: el.clientWidth + 2,
          h: el.getBoundingClientRect().height,
          overflow: el.scrollWidth - el.clientWidth,
          scroll: el.scrollHeight - el.clientHeight,
        }));
        expect.soft(box.overflow, where).toBe(0);
        if (width < 640) expect.soft(box.h, where).toBeLessThanOrEqual(height * 0.88 + 1);
        else {
          expect.soft(box.w, where).toBeGreaterThanOrEqual(360);
          expect.soft(box.w, where).toBeLessThanOrEqual(616);
          // Landscape touch also has a row of search switches. Compare the actual rows
          // with and without the note instead of making them fit a desktop-only cap.
          const rowsWidth = await panel.evaluate((el) => {
            const note = el.querySelector<HTMLElement>('.same, app-color-mode small')!;
            note.style.display = 'none';
            const width = el.clientWidth + 2;
            note.style.removeProperty('display');
            return width;
          });
          expect.soft(box.w, where).toBe(rowsWidth);
          if (scale === 1 && height >= 640 && count === 1) {
            expect.soft(box.w, where).toBeLessThanOrEqual(360);
            expect.soft(box.h, where).toBeLessThanOrEqual(200);
          }

          if (width >= 1280 && scale === 1) expect.soft(box.scroll, where).toBe(0);
        }
        if (count === 12480) {
          await checkRows(
            panel,
            width < 640,
            ctlHeight(!!info.project.use.hasTouch, width) === 44,
            scale,
            where,
          );
          const menu = panel.getByRole('combobox', { name: /^Set:/ });
          await menu.click();
          await expect(panel.getByRole('option')).toHaveCount(61);
          await settleLayout(page);
          await capture(page, 'set-' + name);
          if (width >= 640) {
            // As wide as its longest row (the list rule), and on the screen.
            const listBox = (await panel.locator('.asm-menu section').boundingBox())!;
            expect.soft(listBox.x, where).toBeGreaterThanOrEqual(0);
            expect.soft(listBox.x + listBox.width, where).toBeLessThanOrEqual(width);
            // The longest label is well below the eight visible rows.
            if (scale === 1)
              expect
                .soft((await panel.getByRole('option').last().boundingBox())!.height, where)
                .toBe(ctlHeight(!!info.project.use.hasTouch, width));
          }
          const find = panel.locator('.asm-menu input');
          const current = panel.getByRole('option').first();
          // A wide touch screen keeps focus on the dropdown, so no keyboard jumps up.
          await expect
            .soft(
              width < 640
                ? panel.locator('.asm-menu header button')
                : info.project.use.hasTouch
                  ? menu
                  : find,
            )
            .toBeFocused({ timeout: 500 });
          expect
            .soft(await current.evaluate((el) => getComputedStyle(el).outlineStyle), where)
            .toBe('none');
          await expect(current.locator('.bi-check-lg')).toBeVisible();
          await page.keyboard.press('ArrowDown');
          await expect
            .soft(panel.getByRole('option').nth(1))
            .toHaveCSS('outline-width', '2px', { timeout: 500 });
          await find.fill('Forgotten');
          await expect(panel.getByRole('option')).toHaveText([
            'S59 · Adventures in the Forgotten Realms Commander',
          ]);
          await page.keyboard.press('Escape');
          await expect(menu).toBeFocused();
          await expect(panel).toBeVisible();
          const location = panel.getByRole('combobox', { name: /^Location:/ });
          await location.click();
          await panel.getByRole('option', { name: /^Archive/ }).click();
          await expect(location).toContainText(large.location[0].name);
          await settleLayout(page);
          await capture(page, 'location-' + name);
          await checkWords(panel, location, scale > 1, where);
        } else if (count > 1) {
          const menu = panel.locator('.set-filter-menu button');
          await menu.click();
          await expect(panel.getByRole('option')).toHaveText([
            'Any',
            'M11 · Magic 2011',
            'UND · Unsanctioned',
          ]);
          await settleLayout(page);
          await capture(page, 'set-' + name);
          await page.keyboard.press('Escape');
        }
        if (count > 1) {
          await panel.locator('header .clear').click();
          await expect(status).toHaveText(count.toLocaleString('en-US') + ' cards');
          await expect(first).toHaveAttribute('data-tile-key', initialId);
          expect(queries.at(-1)).toEqual([]);
          await panel.locator('.tag-field button').click();
          const field = panel.getByRole('combobox', { name: 'Exact tag' });
          await expect(field).toBeVisible();
          if (count === 12480) {
            await expect(panel.getByRole('option')).toHaveCount(9);
            await expect(panel.getByText('Type to find more tags')).toBeVisible();
          }
          await settleLayout(page);
          // Against the button: the filtered grid may scroll the panel, and the list follows.
          const place = async () => {
            const at = (await panel.locator('.tag-field button').first().boundingBox())!;
            const box = (await panel.locator('.asm-menu section').boundingBox())!;
            const gap = Math.min(
              Math.abs(at.y - box.y - box.height),
              Math.abs(box.y - at.y - at.height),
            );
            return { gap: Math.round(gap), left: Math.round(box.x - at.x) };
          };
          const position = await place();
          await field.fill('Trade 1');
          await expect(panel.locator('.tag-status')).toContainText('Could not load tags.');
          await settleLayout(page);
          // The phone list is a bottom sheet, which the shared dropdown sizes to its rows.
          if (!(await panel.locator('.asm-menu.sheet').count())) {
            const after = await place();
            expect.soft(after, where).toEqual(position);
          }
          await capture(page, 'tag-failed-' + name);
          await page.keyboard.press('Escape');
          await panel.locator('header .clear').click();
          await expect(first).toHaveAttribute('data-tile-key', initialId);
        }
        await page.keyboard.press('Escape');
        await expect(trigger).toBeFocused();
      },
    });
  });
}
