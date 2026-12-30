import {
  capture,
  ctlHeight,
  expect,
  fonts,
  readInk,
  faintInks,
  noSmallText,
  noCutText,
  noHorizontalScroll,
  openDialog,
  openScreen,
  resize,
  test,
  textScale,
} from './support/kit';

const cards = [
  ['Lightning Bolt', 'm11', '149', 'Magic 2011'],
  ['Sol Ring', 'clb', '339', 'Commander Legends: Battle for Baldur’s Gate'],
  ['Llanowr Elves', '', '', ''],
];
const file = cards
  .map(
    ([name, set, number]) =>
      '1 ' + name + (set ? ' [' + set.toUpperCase() + '] ' + number : '') + ' | finish=nonfoil',
  )
  .join('\n');

function preview(loaded: number) {
  const rows = cards.map(([name, set, number, setName], i) => {
    const known = !!set;
    const oracleId = known ? 'oracle-' + i : null;
    const matched = i < loaded;
    return {
      line: i + 1,
      name,
      setCode: set || null,
      collectorNumber: number || null,
      oracleId,
      status: matched ? 'matched' : 'unmatched',
      reasonCode: known && !matched ? 'printingUnavailable' : null,
      reason: matched
        ? null
        : known
          ? "Printings didn't load. Try again."
          : 'No card has this name.',
      match: matched
        ? {
            name,
            oracleId,
            setCode: set,
            setName,
            collectorNumber: number,
            scryfallId: set + '-' + number,
            imageUriSmall: null,
            owned: { nonfoil: 0, foil: 0, etched: 0 },
          }
        : null,
      candidates: [],
      finish: 'nonfoil',
      finishAssumed: false,
      quantity: 1,
      language: 'en',
      board: 'main',
      condition: null,
      purchasePrice: null,
      currency: null,
      tags: null,
      notes: null,
      location: null,
    };
  });
  return {
    source: 'text',
    matched: loaded,
    unmatched: rows.length - loaded,
    ambiguous: 0,
    invalid: 0,
    newLocations: [],
    rows,
  };
}

test('retry unavailable printings in place, announcing partial and full recovery once', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
  await fonts(page, 'dejavu');
  await openScreen(page, context, 'binder');
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  let reads = 0;
  await page.route('**/api/collections/*/import/preview', async (route) => {
    const request = route.request();
    expect(request.method()).toBe('POST');
    expect(new URL(request.url()).search).toBe('');
    expect(new URL(request.url()).pathname).toBe(
      '/api/collections/c0000000-0000-4000-8000-000000000001/import/preview',
    );
    const body = request.postDataBuffer()!.toString().replace(/\r/g, '');
    expect(body).toContain('name="file"; filename="cards.txt"');
    expect(body).toContain('\n\n' + file + '\n--');
    const read = reads++;
    if (read === 1) await pending;
    // The third read is refused by the rate limit, the fourth loads the rest.
    if (read === 2)
      await route.fulfill({
        status: 429,
        headers: { 'Retry-After': '20' },
        json: { detail: 'Too many imports. Try again in 20 seconds.' },
      });
    else await route.fulfill({ json: preview(Math.min(read, 2)) });
  });
  const dialog = await openDialog(page, 'Import cards');
  await dialog
    .locator('input[type=file]')
    .setInputFiles({ name: 'cards.txt', mimeType: 'text/plain', buffer: Buffer.from(file) });
  await dialog.getByRole('button', { name: 'Preview import' }).click();
  await expect(dialog.locator('.import-summary')).toBeVisible();
  const group = dialog.locator('[aria-labelledby="import-unavailable"]');
  const retry = group.getByRole('button');
  const shot = async (name: string) => {
    await noHorizontalScroll(page, name);
    await noCutText(page, '.import-sheet', { where: name });
    if (name !== 'recovered') {
      // A held or busy button wears the shared off look, which is exempt from text contrast.
      const { inks, unread, textCount } = await readInk(page, '.import-retry', {
        skip: ['button[aria-disabled]'],
      });
      expect(textCount).toBeGreaterThanOrEqual(1);
      expect([...unread, ...faintInks(inks)]).toEqual([]);
      await noSmallText(page, '.import-retry', { where: name });
    }
    await capture(page, name);
    if (info.project.name === 'se-375' && process.env['CAPTURE_DIR']) {
      const body = dialog.locator('.import-body');
      const top = await body.evaluate((el) => el.scrollTop);
      for (const size of [
        { width: 320, height: 568 },
        { width: 667, height: 375 },
      ]) {
        await resize(page, size);
        await textScale(page, size.width === 320 ? 2 : 1);
        const focus = name === 'recovered' ? dialog.locator('#import-missing') : retry;
        await focus.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await capture(page, name + '-' + size.width);
        await noHorizontalScroll(page, name);
        await noCutText(page, '.import-sheet', { where: name });
      }
      await resize(page, { width: 375, height: 667 });
      await textScale(page, 1);
      await body.evaluate((el, y) => (el.scrollTop = y), top);
      await page.emulateMedia({ forcedColors: 'active' });
      await capture(page, name + '-forced');
      await page.emulateMedia({ forcedColors: 'none' });
    }
  };
  await expect(group.locator('h3')).toHaveText("Printings didn't load 2", { timeout: 3000 });
  await expect(group).toContainText('The names are right. Try again, or these cards are skipped.');
  await expect(group.locator('.import-row-name')).toHaveText(['Lightning Bolt', 'Sol Ring']);
  await expect(retry).toHaveText('Try again');
  await expect(dialog.locator('#import-missing')).toHaveText('Not found 1');
  if (info.project.name === 'se-375') {
    const row = await group.locator('li').first().boundingBox();
    const body = await dialog.locator('.import-body').boundingBox();
    expect(row!.y + row!.height).toBeLessThanOrEqual(body!.y + body!.height);
  }
  await shot('after');
  const box = await retry.boundingBox();
  expect(box?.height).toBe(ctlHeight(!!info.project.use.hasTouch, page.viewportSize()!.width));
  await dialog.evaluate((el) => {
    const spoken: string[] = [];
    new MutationObserver((records) => {
      for (const { target } of records) {
        const at = target instanceof Element ? target : target.parentElement;
        const live = at?.closest('[role=status]:not([aria-live=off])');
        if (live?.textContent?.trim()) spoken.push(live.textContent.trim());
      }
    }).observe(el, { subtree: true, characterData: true, childList: true });
    Object.assign(el, { spoken });
  });
  await retry.press('Enter');
  await expect(retry).toHaveAttribute('aria-busy', 'true');
  await expect(retry).toBeFocused();
  expect((await retry.boundingBox())?.width).toBe(box?.width);
  await shot('busy');
  release();
  await expect(group.locator('h3')).toHaveText("Printings didn't load 1");
  await expect(retry).toBeFocused();
  await expect(retry).toBeDisabled();
  await expect(retry).toHaveCSS('opacity', '0.4');
  await expect(retry).toHaveCSS('cursor', 'not-allowed');
  await expect(retry).toHaveAccessibleDescription('in 15 s');
  expect((await retry.boundingBox())?.width).toBe(box?.width);
  // Rows arrived above the button; the list scrolled so that it stayed under the finger. At a
  // desktop the sheet itself grows and the list is too short to scroll that far.
  if (info.project.name === 'se-375')
    expect(Math.abs((await retry.boundingBox())!.y - box!.y)).toBeLessThanOrEqual(1);
  await expect(dialog.locator('.import-ready .import-row-name')).toHaveText(['Lightning Bolt']);
  await expect(retry).toBeInViewport({ ratio: 1 });
  await shot('hold');
  // openScreen freezes Date. Move past the hold and let the next timer tick run.
  await page.clock.setFixedTime(new Date(await page.evaluate(() => Date.now() + 16000)));
  await expect(retry).toBeEnabled();
  await expect(retry).toHaveCSS('opacity', '1');
  await retry.press('Enter');
  const alert = group.getByRole('alert');
  await expect(alert).toHaveText('Too many imports.');
  await expect(retry).toBeFocused();
  await expect(retry).toHaveAccessibleDescription('in 20 s');
  await expect(alert).toBeInViewport({ ratio: 1 });
  const below = (await group.locator('li').first().boundingBox())!.y;
  const sentence = (await alert.boundingBox())!;
  expect(Math.round(below - sentence.y - sentence.height)).toBe(8);
  // A lone button keeps its own width beside the card's name.
  await expect(dialog.locator('.import-row-actions').first()).toHaveCSS('flex', '0 0 auto');
  if (info.project.name === 'desktop-1280') {
    // It ends where the row's padding and border do.
    const fix = dialog.getByRole('button', { name: 'Fix Llanowr Elves' });
    const button = (await fix.boundingBox())!;
    const row = (await fix.locator('xpath=ancestor::li[1]').boundingBox())!;
    expect(Math.round(row.x + row.width - button.x - button.width)).toBe(13);
  }
  await shot('limited');
  await page.clock.setFixedTime(new Date(await page.evaluate(() => Date.now() + 21000)));
  await expect(retry).toBeEnabled();
  await retry.press('Enter');
  await expect(group).toHaveCount(0);
  await expect(dialog.locator('#import-missing')).toBeFocused();
  await expect(dialog.locator('.import-ready .import-row-name')).toHaveText([
    'Lightning Bolt',
    'Sol Ring',
  ]);
  expect(await dialog.evaluate((el) => (el as HTMLElement & { spoken: string[] }).spoken)).toEqual([
    '1 card loaded, 1 still missing',
    '1 card loaded, 0 still missing',
  ]);
  expect(reads).toBe(4);
  // The ring stands off the heading's words, and stays off the first row below.
  const ring = dialog.locator('#import-missing');
  await expect(ring).toHaveCSS('outline-offset', '-2px');
  const gap = await ring.evaluate((h3) => {
    const words = document.createRange();
    words.selectNodeContents(h3);
    return words.getBoundingClientRect().left - h3.getBoundingClientRect().left;
  });
  expect(Math.round(gap)).toBe(8);
  await expect(dialog.locator('#import-missing')).toBeInViewport({ ratio: 1 });
  await shot('recovered');
});
