import {
  test,
  fonts,
  expect,
  openScreen,
  openDialog,
  capture,
  settle,
  textScale,
  resize,
  noHorizontalScroll,
  noSmallText,
  findHorizontalScroll,
  ctlHeight,
} from './support/kit';
import type { Locator } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
const endpoint = '**/api/decks/import';
const cases = [
  [
    'printingUnavailable',
    'Added, but changed',
    "Printings didn't load. Added without this printing.",
    '4 Spellstutter Sprite (MM3) 50',
  ],
  [
    'finishUnchecked',
    'Not added',
    'The finish couldn’t be checked. Add this card in the deck.',
    '1 Island *E*',
  ],
  [
    'printingFallback',
    'Added, but changed',
    'That printing doesn’t exist. The newest one was used.',
    '1 Sol Ring (ZZZ) 1',
  ],
  [
    'extraCommander',
    'Added, but changed',
    'There are already two commanders. Kept in the main deck.',
    '1 Krenko, Mob Boss *CMDR*',
  ],
  [
    'commanderNotAllowed',
    'Added, but changed',
    'This format has no commanders. Kept in the main deck.',
    '1 Atraxa, Praetors’ Voice *CMDR*',
  ],
  [
    'sideboardGuess',
    'Added, but changed',
    'No sideboard heading. Moved to the sideboard.',
    '1 Negate (M20) 69',
  ],
  ['companion', 'Not added', 'Decks have no companion slot yet.', '1 Kaheera, the Orphanguard'],
  ['quantity', 'Not added', 'A line takes 1 to 99 copies.', '100 Forest'],
  ['finish', 'Not added', 'That finish isn’t available for this printing.', '1 Black Lotus *F*'],
  ['board', 'Not added', 'The row names an unknown board.', 'Island,1,Reserves'],
  ['unmatched', 'Not added', 'No card has this name.', '1 Lightning Blot'],
  ['invalid', 'Not added', 'This line is not a card entry.', '4 ???'],
  ['other', 'Check in deck', 'Check this line in the deck.', '1 Plains'],
];
const issues = cases.map(([reason, , , text], i) => ({ reason, text, line: i + 1 }));
issues.push({ reason: 'unmatched', line: cases.length + 1, text: '1 Goblin Guidee' });
const list = issues.map((i) => i.text).join('\n');
const file = {
  name: 'Faeries.txt',
  mimeType: 'text/plain',
  buffer: Buffer.from('4 Island\n1 Counterspell'),
};
const result = {
  deck,
  cardsResolved: deck.cards.length,
  cardsTotal: deck.cards.length,
  unresolvedCards: [],
  issues: [],
};
const mixed = {
  ...result,
  issues,
  cardsResolved: 6,
  cardsTotal: issues.length,
  unresolvedCards: issues
    .filter((i) => cases.find(([key]) => key === i.reason)?.[1] === 'Not added')
    .map((i) => i.text),
};
const submit = (modal: Locator) => modal.locator('.submit-btn');
const picker = (modal: Locator) => modal.locator('input[type=file]');
test.beforeEach(async ({ page, context }) => {
  await openScreen(page, context, 'decks');
});
test('keyboard paste omits a blank name and default format and opens the new deck', async ({
  page,
}) => {
  await page.route(endpoint, (r) => r.fulfill({ json: result }));
  const opener = page.locator('button.import-btn').first();
  await opener.focus();
  await page.keyboard.press('Enter');
  const modal = page.locator('.import-modal');
  await expect(modal.locator('textarea')).toBeFocused();
  await page.keyboard.type('4 Island');
  await page.keyboard.press('Tab');
  await expect(modal.locator('#import-deck-name')).toBeFocused();
  await page.keyboard.type('   ');
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(modal.locator('textarea')).toHaveValue('4 Island');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  await expect(submit(modal)).toBeFocused();
  const request = page.waitForRequest(endpoint);
  await page.keyboard.press('Enter');
  expect((await request).postDataJSON()).toEqual({ text: '4 Island' });
  await expect(page).toHaveURL(new RegExp('/deck/' + deck.id + '$'));
});
test('a dropped file replaces the paste until removed and sends one file with both overrides', async ({
  page,
}) => {
  const modal = await openDialog(page, 'Import Deck');
  await modal.locator('textarea').fill('1 Forest');
  await picker(modal).setInputFiles(file);
  await expect(modal.locator('textarea')).toHaveCount(0);
  await modal.getByRole('button', { name: 'Remove file' }).click();
  await expect(modal.locator('textarea')).toBeFocused();
  await expect(modal.locator('textarea')).toHaveValue('1 Forest');
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(['4 Island'], 'Blue.txt'));
    return data;
  });
  await modal.locator('textarea').dispatchEvent('drop', { dataTransfer: transfer });
  await expect(modal.getByText('Blue.txt', { exact: true })).toBeVisible();
  await modal.locator('#import-deck-name').fill(' A & B ');
  await modal.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Pauper' }).click();
  const upload = '**/api/decks/import/file*';
  await page.route(upload, (r) => r.fulfill({ json: result }));
  const sent = page.waitForRequest(upload);
  await submit(modal).click();
  const req = await sent;
  expect(req.method()).toBe('POST');
  expect(new URL(req.url()).search).toBe('?name=A%20%26%20B&format=pauper');
  expect(req.headers()['content-type']).toContain('multipart/form-data');
  expect(req.postDataBuffer()?.toString()).toContain('name="file"; filename="Blue.txt"');
  await expect(page).toHaveURL(new RegExp('/deck/' + deck.id + '$'));
});
test('refused files explain the limit before sending', async ({ page }) => {
  const modal = await openDialog(page, 'Import Deck');
  await picker(modal).setInputFiles({ ...file, name: 'bad.pdf' });
  await expect(modal.getByRole('alert')).toContainText('Choose a TXT, CSV or DEK file.');
  await picker(modal).setInputFiles({ ...file, buffer: Buffer.alloc(2097153) });
  await expect(modal.getByRole('alert')).toContainText('larger than 2 MB');
  await expect(submit(modal)).toBeDisabled();
});
test('each issue names its line and consequence before Open deck', async ({ page }) => {
  const modal = await openDialog(page, 'Import Deck');
  await page.route(endpoint, (r) => r.fulfill({ json: mixed }));
  await modal.locator('textarea').fill(list);
  await submit(modal).click();
  await expect(modal.getByRole('status')).toContainText('16 cards added. 14 lines need a look.');
  for (const [i, [, heading, why, text]] of cases.entries()) {
    const row = modal
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: heading }) })
      .getByRole('listitem')
      .filter({ hasText: text });
    await expect(row).toContainText('Line ' + (i + 1));
    await expect(row).toContainText(why);
  }
  await expect(submit(modal)).toBeFocused();
  // One column of line numbers and one of texts, across the groups.
  for (const part of ['.line-number', '.line-number + div']) {
    const starts = await modal
      .locator('[data-line] > ' + part)
      .evaluateAll((nodes) => nodes.map((n) => Math.round(n.getBoundingClientRect().left)));
    expect(new Set(starts).size, part).toBe(1);
  }
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp('/deck/' + deck.id + '$'));
});
test('printing lookup failures give each line its next step', async ({ page }) => {
  const modal = await openDialog(page, 'Import Deck');
  const entries = issues.slice(0, 2);
  const text = entries.map((i) => i.text).join('\n');
  const card = deck.cards[0];
  const cardDetails = { ...card.cardDetails, cardId: card.oracleId };
  const unpinned = { ...card, cardDetails, scryfallId: null };
  const json = {
    ...result,
    deck: { ...deck, name: 'Imported Deck', cards: [unpinned] },
    cardsResolved: 1,
    cardsTotal: 2,
    unresolvedCards: [entries[1].text],
    issues: entries,
  };
  await page.route(endpoint, (r) => r.fulfill({ json }));
  await modal.locator('textarea').fill(text);
  const request = page.waitForRequest(endpoint);
  await submit(modal).click();
  const sent = await request;
  expect(sent.method()).toBe('POST');
  expect(sent.postDataJSON()).toEqual({ text });
  await expect(modal.getByRole('status')).toContainText('4 cards added. 2 lines need a look.');
  const messages = modal.locator('[data-line] div > div');
  await expect(messages).toHaveText([cases[1][2], cases[0][2]]);
  if (page.viewportSize()?.width === 375) {
    await fonts(page, 'dejavu');
    const lines = await messages.evaluateAll((nodes) =>
      nodes.map((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getClientRects().length;
      }),
    );
    expect(lines).toHaveLength(2);
    for (const count of lines) {
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThanOrEqual(2);
    }
  }
});

test('the window is titled Import deck and Format reads like the name field', async ({ page }) => {
  const modal = await openDialog(page, 'Import Deck');
  await expect(modal.getByRole('heading', { name: 'Import deck', exact: true })).toBeVisible();
  const type = (field: Locator) =>
    field.evaluate((n) => {
      const s = getComputedStyle(n);
      return { size: s.fontSize, weight: s.fontWeight, family: s.fontFamily };
    });
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    expect(await type(modal.getByRole('combobox')), scale * 100 + '%').toEqual(
      await type(modal.locator('#import-deck-name')),
    );
  }
});
test('300 lines scroll inside the dialog with Open deck in view', async ({ page }) => {
  const modal = await openDialog(page, 'Import Deck');
  const many = Array.from({ length: 300 }, (_, i) => ({
    line: i + 1,
    reason: 'unmatched',
    text: '1 ' + 'a'.repeat(145) + i,
  }));
  await page.route(endpoint, (r) =>
    r.fulfill({
      json: {
        ...result,
        deck: { ...deck, cards: [] },
        cardsResolved: 0,
        cardsTotal: 300,
        issues: many,
        unresolvedCards: many.map((i) => i.text),
      },
    }),
  );
  await modal.locator('textarea').fill(many.map((i) => i.text).join('\n'));
  await submit(modal).click();
  await expect(modal.getByRole('status')).toContainText('0 cards added. 300 lines need a look.');
  await expect(modal.getByRole('listitem')).toHaveCount(300);
  await expect(submit(modal)).toBeInViewport({ ratio: 1 });
  await modal.getByRole('listitem').last().scrollIntoViewIfNeeded();
  await expect(modal.getByText('Line 300', { exact: true })).toBeInViewport();
  await expect(submit(modal)).toBeInViewport({ ratio: 1 });
  await expect(modal.getByRole('status')).not.toBeInViewport();
});

for (const [status, why] of [
  [0, 'This deck may already be there. Check your decks first.'],
  [400, 'The list has no card lines.'],
  [408, 'This deck may already be there. Check your decks first.'],
  [413, 'The file is larger than 2 MB. Split it and import each part.'],
  [429, 'Too many requests. Try again in 17 seconds.'],
  [500, 'The server had a fault. Try again in a moment.'],
] as const) {
  test('failure ' + status + ' keeps the draft and retries it', async ({ page }) => {
    const modal = await openDialog(page, 'Import Deck');
    const useFile = status === 413 || status === 408;
    const url = useFile ? endpoint + '/file*' : endpoint;
    const text = status === 400 ? '// comment' : '4 Island';
    if (useFile) await picker(modal).setInputFiles(file);
    else await modal.locator('textarea').fill(text);
    await modal.locator('#import-deck-name').fill('Blue');
    await modal.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Modern' }).click();
    let attempts = 0;
    await page.route(url, (r) => {
      attempts++;
      if (status === 0) return r.abort();
      return r.fulfill({
        status,
        headers: { 'Retry-After': '17' },
        json: { status, detail: status === 400 ? why : '' },
      });
    });
    await submit(modal).click();
    await expect(modal.getByRole('alert')).toContainText(why);
    await expect(modal.locator('#import-deck-name')).toHaveValue('Blue');
    await expect(modal.getByRole('combobox')).toHaveAccessibleName('Format: Modern');
    if (useFile) await expect(modal.getByText(file.name)).toBeVisible();
    else await expect(modal.locator('textarea')).toHaveValue(text);
    await modal.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(() => attempts).toBe(2);
  });
}
test('the form and mixed issues keep the primary action visible at both text sizes', async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const touch = !!info.project.use.hasTouch;
  for (const [width, height] of touch
    ? [
        [375, 667],
        [667, 375],
        [320, 568],
      ]
    : [[1280, 800]]) {
    await resize(page, { width, height });
    for (const scale of [1, 2] as const) {
      await textScale(page, scale);
      const modal = await openDialog(page, 'Import Deck');
      const shot = async (state: string) => {
        const where = width + 'x' + height + '-' + scale * 100 + '-' + state;
        await settle(modal);
        await capture(page, where);
        await expect(submit(modal), where).toBeInViewport({ ratio: 1 });
        await noHorizontalScroll(page, where);
        expect(await findHorizontalScroll(page, '.import-modal'), where).toEqual([]);
        if (scale === 1) await noSmallText(page, '.import-modal', { where });
      };
      await shot('empty');
      const choose = modal.getByRole('button', { name: 'Choose a file' });
      // The title, the form and the footer keep one pair of edges.
      const edges = await modal
        .locator('.modal-header, .modal-body, .modal-actions')
        .evaluateAll((parts) =>
          parts.map(
            (n) => getComputedStyle(n).paddingLeft + ' ' + getComputedStyle(n).paddingRight,
          ),
        );
      expect(new Set(edges).size, width + ' at ' + scale + ': ' + edges.join(', ')).toBe(1);
      if (scale === 1)
        expect((await choose.boundingBox())!.height).toBeCloseTo(ctlHeight(touch, width), 0);
      await modal.locator('textarea').fill(list);
      await shot('pasted');
      await picker(modal).setInputFiles(file);
      await shot('file');
      await modal.getByRole('button', { name: 'Remove file' }).click();
      await page.route(endpoint, (r) => r.fulfill({ json: mixed }), { times: 1 });
      await page.route(endpoint, (r) => r.fulfill({ status: 500, json: { status: 500 } }), {
        times: 1,
      });
      await submit(modal).click();
      await expect(modal.getByRole('alert')).toBeVisible();
      await shot('failure');
      await submit(modal).click();
      await expect(modal.getByRole('listitem')).toHaveCount(issues.length);
      await shot('issues');
      await page.keyboard.press('Escape');
      await expect(modal).toHaveCount(0);
    }
  }
});
test('no offline bar lies over the no-answer alert', async ({ page }, info) => {
  for (const [width, height, scale] of info.project.use.hasTouch
    ? ([
        [375, 667, 1],
        [667, 375, 1],
        [320, 568, 2],
      ] as const)
    : ([[1280, 800, 1]] as const)) {
    await resize(page, { width, height });
    await textScale(page, scale);
    const modal = await openDialog(page, 'Import Deck');
    await modal.locator('textarea').fill('1 Island');
    await page.route(endpoint, (r) => r.abort(), { times: 1 });
    await page.route('**/api/decks', (r) => r.abort(), { times: 1 });
    await submit(modal).click();
    const bar = page.locator('.status-line.is-up');
    await expect(bar).toBeVisible();
    const where = width + 'x' + height + '-' + scale * 100;
    await expect(modal.getByRole('alert').locator('strong')).toHaveText('No answer');
    await settle(modal);
    await capture(page, where + '-no-answer');
    const under = (await bar.boundingBox())!;
    for (const part of ['[role=alert] strong', '[role=alert] strong + div', '.modal-close-btn']) {
      const box = (await modal.locator(part).boundingBox())!;
      expect(box.y, where + ' ' + part).toBeGreaterThanOrEqual(under.y + under.height - 1);
    }
    await expect(modal.getByRole('alert')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await page.reload();
  }
});
test('Remove file sits by the name, no divider ends a group and the example is whole', async ({
  page,
}, info) => {
  const touch = !!info.project.use.hasTouch;
  const long = { ...file, name: 'A very long list name that has to wrap in its own column.txt' };
  for (const [width, height, scale] of touch
    ? ([
        [375, 667, 1],
        [320, 568, 2],
      ] as const)
    : ([[1280, 800, 1]] as const)) {
    await resize(page, { width, height });
    await textScale(page, scale);
    const modal = await openDialog(page, 'Import Deck');
    const where = width + '-' + scale * 100;
    const area = modal.locator('textarea');
    const room = await area.evaluate((n) => {
      const css = getComputedStyle(n);
      const lines = 3 * parseFloat(css.lineHeight);
      return n.clientHeight - lines - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
    });
    expect(room, where + ' third example line').toBeGreaterThanOrEqual(-1);
    await capture(page, where + '-empty-after');
    await picker(modal).setInputFiles(long);
    const name = (await modal.getByText(long.name).boundingBox())!;
    const remove = (await modal.getByRole('button', { name: 'Remove file' }).boundingBox())!;
    // Large text on a 320 px phone has no room for both: the button goes under the name.
    if (scale === 1) {
      expect(remove.x, where + ' beside').toBeGreaterThanOrEqual(name.x + name.width);
      expect(remove.y, where + ' level').toBeLessThan(name.y + name.height);
    } else expect(remove.y, where + ' under').toBeGreaterThanOrEqual(name.y + name.height);
    await noHorizontalScroll(page, where);
    await capture(page, where + '-file-after');
    await modal.getByRole('button', { name: 'Remove file' }).click();
    await area.fill(list);
    await page.route(endpoint, (r) => r.fulfill({ json: mixed }), { times: 1 });
    await submit(modal).click();
    const last = modal.locator('li:last-child').first();
    await expect(last).toHaveCSS('border-bottom-width', '0px');
    await capture(page, where + '-review-after');
    await page.keyboard.press('Escape');
  }
});
