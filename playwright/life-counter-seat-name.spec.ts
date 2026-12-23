import {
  capture,
  expect,
  fonts,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  openRoute,
  resize,
  settle,
  sweep,
  textScale,
  test,
  WORST_CASE,
} from './support/kit';

// MtgEngine#650. A player panel's name ran under its "•••" seat menu: the name filled the whole
// head, and the menu is drawn over the top right corner, so the last letters of a long name (or
// of "Player 3" at 200% text) sat under it, 35 px deep at 320 px. The head now keeps the menu's
// width free and the name sizes itself inside what is left (title-box). A name that does not fit
// ends in an ellipsis on one line, not a second line: the panel has a fixed height, and a second
// line pushes the life total into the counter chips below it. The whole name stays reachable.

const LIFE_COUNTER = { id: 'life-counter', path: '/tools/life-counter', ready: '.setup' };

/** The phone floor and the SE, a phone sideways, desktop, and forced colours at the SE. */
const SIZES: Record<string, (number | { width: number; height: number })[]> = {
  'se-375': [320, 375],
  'phone-landscape': [{ width: 667, height: 375 }],
  'desktop-1280': [1280],
  'forced-colors': [320, 375],
};

/** The panel (1-based, as `nth-of-type` counts it) and its two parts. */
const panel = (n: number) => `app-player-panel:nth-of-type(${n})`;

test('a seat name never runs under its seat menu, in 2 and 4 seats, Face across on and off, at 100%, 160% and 200% text', async ({
  page,
  context,
}, info) => {
  const sizes = SIZES[info.project.name];
  test.skip(!sizes, 'the phone floor, the SE, a phone sideways, desktop and forced colours');
  test.setTimeout(240_000);
  await openRoute(page, context, LIFE_COUNTER);
  await fonts(page, 'dejavu');
  // Every size is measured even after one fails, so a run names all of them.
  const failures: string[] = [];

  for (const seats of [2, 4]) {
    await page.getByRole('radio', { name: String(seats), exact: true }).click();
    await page.getByRole('button', { name: 'Start' }).click();
    // The first seat wears a long name of words, the second one long word; the rest keep theirs.
    const [words, oneWord] = WORST_CASE.seatNames;
    for (const [i, name] of [words, oneWord].entries()) {
      await page
        .getByRole('button', { name: /^Options for / })
        .nth(i)
        .click();
      await page.getByRole('tab', { name: 'Seat' }).click();
      await page.getByLabel('Name').fill(name);
      await page.getByRole('button', { name: 'Close' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    const toggle = page.getByRole('switch', { name: 'Face across' });

    for (const faceAcross of [true, false]) {
      if ((await toggle.isChecked()) !== faceAcross) await toggle.click();
      await sweep(page, {
        widths: sizes,
        scales: [1, 1.6, 2],
        each: async ({ width, height, scale, where }) => {
          const here = `${seats} seats, Face across ${faceAcross ? 'on' : 'off'}, ${where}`;
          await capture(
            page,
            `life-counter-seat-name-${seats}-${faceAcross ? 'across' : 'flat'}-${width}x${height}-x${scale}`,
          );
          await noHorizontalScroll(page, here).catch((e: Error) => failures.push(e.message));
          for (let n = 1; n <= seats; n++) {
            await noOverlappingText(page, `${panel(n)} .panel-face`, {
              where: `in seat ${n}, ${here}`,
            }).catch((e: Error) => failures.push(e.message));
            // The reserved width itself: the name's own box ends before the menu's begins.
            const hit = await page.evaluate((root) => {
              const name = document.querySelector(`${root} .seat-name`)!.getBoundingClientRect();
              const menu = document.querySelector(`${root} .seat-menu`)!.getBoundingClientRect();
              const across = Math.min(name.right, menu.right) - Math.max(name.left, menu.left);
              const down = Math.min(name.bottom, menu.bottom) - Math.max(name.top, menu.top);
              return across > 0.5 && down > 0.5
                ? `${Math.round(across)} x ${Math.round(down)}`
                : '';
            }, panel(n));
            if (hit) failures.push(`seat ${n}'s name box overlaps its menu by ${hit}, ${here}`);
          }
        },
      });
    }
    await page.getByRole('button', { name: 'New game' }).click();
  }
  expect(failures.join('\n\n')).toBe('');
});

test('a long name takes a second line where the face has the height for it, and keeps to one where it does not', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'the sizes are set here');
  await openRoute(page, context, LIFE_COUNTER);
  await fonts(page, 'dejavu');
  await page.getByRole('radio', { name: '4', exact: true }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  const [name] = WORST_CASE.seatNames;
  await page
    .getByRole('button', { name: /^Options for / })
    .first()
    .click();
  await page.getByRole('tab', { name: 'Seat' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const lines = () =>
    page
      .locator(`${panel(1)} .seat-name`)
      .evaluate((el) =>
        Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)),
      );

  // Measured faces (DejaVu): 266 px at 375 x 667, 190 px at 320 x 568, 120 px sideways.
  for (const [size, scale, expected] of [
    [{ width: 375, height: 667 }, 1, 2],
    [{ width: 320, height: 568 }, 2, 2],
    [{ width: 667, height: 375 }, 1, 2],
    [{ width: 667, height: 375 }, 1.6, 1],
    [{ width: 667, height: 375 }, 2, 1],
  ] as const) {
    await resize(page, size);
    await textScale(page, scale);
    expect(
      await lines(),
      `lines of the name at ${size.width} x ${size.height}, ${scale * 100}%`,
    ).toBe(expected);
  }
});

test('a name cut with an ellipsis is still read in full: tooltip, menu name and sheet title', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'the names do not depend on the device');
  await openRoute(page, context, LIFE_COUNTER);
  await fonts(page, 'dejavu');
  await page.getByRole('button', { name: 'Start' }).click();
  await textScale(page, 2);
  await resize(page, { width: 320, height: 667 });

  // A finger has no tooltip: the sheet the menu opens is where a phone reads the whole name, so
  // its title must show all of it, the one long word included.
  for (const [i, name] of WORST_CASE.seatNames.entries()) {
    await page
      .getByRole('button', { name: /^Options for / })
      .nth(i)
      .click();
    await page.getByRole('tab', { name: 'Seat' }).click();
    await page.getByLabel('Name').fill(name);
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const shown = page.locator(`${panel(i + 1)} .seat-name`);
    const cut = await shown.evaluate(
      (el) => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight,
    );
    expect(cut, `"${name}" is cut here, so the rest of the test means something`).toBe(true);
    await expect(shown).toHaveAttribute('title', name);
    await page.getByRole('button', { name: `Options for ${name}` }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('heading', { name })).toBeVisible();
    await settle(page); // The drawer slides in: sizes are read at rest.
    await noCutText(page, '.sheet-header', { where: `the sheet title for "${name}"` });
    await sheet.getByRole('button', { name: 'Close' }).click();
  }
});
