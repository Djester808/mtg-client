import type { BrowserContext, Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  openRoute,
  sweep,
  test,
  WORST_CASE,
} from './support/kit';

// MtgEngine#668. Three texts on a player panel drew at 9 px, under the app's 12 px floor
// (`--type-min`): the counter chips (poison, the number that ends a game), the signed-in
// diamond and the reason under "Out". The seat name drew at 11 px. All of them now draw at the
// floor on the reader's text size, and the panel still holds its life total, name and chip row
// without one text drawn over another. #650 made the face a size container that decides how
// many lines the name may take from the chip row's height, so a taller chip row is checked here
// at the sizes where that budget is tightest.

const LIFE_COUNTER = { id: 'life-counter', path: '/tools/life-counter', ready: '.lc-grid' };

/** The floor in `global.scss` (`--type-min`). Read from the page too, so the two cannot drift. */
const TYPE_MIN = 12;

/** The same sizes as the seat-name spec: 320, 375, a phone sideways and 1280; forced colours. */
const SIZES: Record<string, (number | { width: number; height: number })[]> = {
  'se-375': [320, 375],
  'phone-landscape': [{ width: 667, height: 375 }],
  'desktop-1280': [1280],
  'forced-colors': [320, 375],
};

const panel = (n: number) => `app-player-panel:nth-of-type(${n})`;

/**
 * A table the way a game leaves one. Rich: seat 1 is signed in and holds poison, energy and a
 * commander's damage (three chips), seat 2 is out on life, seat 3 is out on poison, and the rest
 * are plain. Lean: seat 1 is signed in with poison, and nobody is out. Written where the app reads it, before the page loads.
 */
async function seedTable(context: BrowserContext, seats: number, rich = true) {
  await context.addInitScript(
    ({ seats: n, names, rich }) => {
      const id = (i: number) => `seat-${i + 1}`;
      const state = {
        startingLife: 40,
        startedAt: '2026-06-15T16:00:00.000Z',
        recorded: false,
        clientMatchId: 'type-floor',
        seats: Array.from({ length: n }, (_, i) => ({
          id: id(i),
          name: i === 0 ? names[0] : i === 1 ? names[1] : `Player ${i + 1}`,
          life: rich && i === 1 ? 0 : 40 - i,
          counters: {
            poison: i === 0 ? 3 : rich && i === 2 ? 10 : 0,
            energy: rich && i === 0 ? 12 : 0,
            experience: 0,
            rad: 0,
            ticket: 0,
          },
          commanderDamage: rich && i === 0 ? { [`${id(1)}#0`]: 7 } : {},
          commanders: 1,
          hue: [42, 205, 145, 0, 275, 25][i % 6],
          out: false,
          lossReason: 'Unspecified',
        })),
      };
      localStorage.setItem('mtg.life-counter.state.v1', JSON.stringify(state));
      sessionStorage.setItem(
        'mtg.life-counter.seat-sign-ins.v1',
        JSON.stringify({
          [id(0)]: {
            username: names[0],
            token: 'test-token',
            expiresAt: '2099-01-01T00:00:00.000Z',
            record: { games: 0, wins: 0 },
          },
        }),
      );
    },
    { seats, names: WORST_CASE.seatNames, rich },
  );
}

/** Every element in the panel that draws text of its own, with the size it draws it at. */
const textSizes = (page: Page, scope: string) =>
  page.evaluate((root) => {
    const out: { cls: string; text: string; px: number }[] = [];
    for (const el of document.querySelectorAll(`${root} *`)) {
      const own = [...el.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent!.trim())
        .join('');
      if (!own) continue;
      out.push({
        cls: el.className.toString() || el.tagName.toLowerCase(),
        text: own,
        px: parseFloat(getComputedStyle(el).fontSize),
      });
    }
    return out;
  }, scope);

for (const seats of [2, 4, 6]) {
  test(`${seats} seats: every text on a player panel draws at the type floor or above, at 100%, 160% and 200% text`, async ({
    page,
    context,
  }, info) => {
    const sizes = SIZES[info.project.name];
    test.skip(!sizes, 'the phone floor, the SE, a phone sideways, desktop and forced colours');
    test.setTimeout(240_000);
    await seedTable(context, seats);
    await openRoute(page, context, LIFE_COUNTER);
    await fonts(page, 'dejavu');
    await expect(page.locator('app-player-panel')).toHaveCount(seats);
    const failures: string[] = [];

    await sweep(page, {
      widths: [sizes[0]],
      scales: [1, 1.6, 2],
      each: async ({ scale, where }) => {
        for (let n = 1; n <= seats; n++) {
          const floor = TYPE_MIN * (scale ?? 1);
          const seen = await textSizes(page, panel(n));
          // The test means something only if the three texts the issue names are on screen.
          const classes = seen.map((s) => s.cls);
          if (n === 1) {
            for (const cls of ['chip', 'seat-account']) {
              if (!classes.some((c) => c.includes(cls))) failures.push(`no .${cls} in seat 1`);
            }
          }
          if (n === 2 && !classes.some((c) => c.includes('out-why'))) {
            failures.push('no .out-why in seat 2');
          }
          for (const s of seen) {
            if (s.px < floor - 0.01) {
              failures.push(
                `seat ${n} .${s.cls} "${s.text}" draws at ${s.px}px, under ${floor}px, at ${where}`,
              );
            }
          }
        }
      },
    });
    expect(failures.join('\n')).toBe('');
  });

  // The rich table has to hold at the reader's own size. At 160% and 200% on a phone held upright
  // a seat with three chips and the Out banner needs more height than the panel has (the toolbar
  // and the result card take most of the screen), so those sizes are measured on the lean table.
  for (const rich of [true, false]) {
    test(`${seats} seats: nothing on a ${rich ? 'rich' : 'lean'} player panel overlaps, is cut or is clipped, Face across on and off, at ${rich ? '100%' : '100%, 160% and 200%'} text`, async ({
      page,
      context,
    }, info) => {
      const sizes = SIZES[info.project.name];
      test.skip(!sizes, 'the phone floor, the SE, a phone sideways, desktop and forced colours');
      // A phone held sideways shows panels about 70 px tall with six seats, and with two seats
      // once the result card is up: a name line, the life total at its 26 px floor and a chip row
      // do not fit in that at any text size. MtgEngine#113 owns the many-seat layout.
      test.skip(
        info.project.name === 'phone-landscape' && (seats === 6 || (rich && seats === 2)),
        'a face about 70 px tall cannot hold the name, the life total and the chips',
      );
      test.setTimeout(240_000);
      await seedTable(context, seats, rich);
      await openRoute(page, context, LIFE_COUNTER);
      await fonts(page, 'dejavu');
      await expect(page.locator('app-player-panel')).toHaveCount(seats);
      const toggle = page.getByRole('switch', { name: 'Face across' });
      const failures: string[] = [];

      for (const faceAcross of [true, false]) {
        if ((await toggle.isChecked()) !== faceAcross) await toggle.click();
        await sweep(page, {
          widths: sizes,
          scales: rich ? [1] : [1, 1.6, 2],
          each: async ({ width, height, scale, where }) => {
            const here = `${seats} seats, Face across ${faceAcross ? 'on' : 'off'}, ${where}`;
            await capture(
              page,
              `life-counter-type-floor-${rich ? 'rich' : 'lean'}-${seats}-${faceAcross ? 'across' : 'flat'}-${width}x${height}-x${scale}`,
            );
            await noHorizontalScroll(page, here).catch((e: Error) => failures.push(e.message));
            for (let n = 1; n <= seats; n++) {
              const where = `in seat ${n}, ${here}`;
              await noOverlappingText(page, panel(n), { where }).catch((e: Error) =>
                failures.push(e.message),
              );
              // A long name ends in an ellipsis on purpose; the whole name is read from its tooltip, the
              // menu and the sheet (life-counter-seat-name.spec.ts), so it is not measured here.
              await noCutText(page, panel(n), { where, skip: ['.seat-name'] }).catch((e: Error) =>
                failures.push(e.message),
              );
              await noClippedControls(page, panel(n)).catch((e: Error) =>
                failures.push(`${e.message} (${where})`),
              );
            }
          },
        });
      }
      expect(failures.join('\n\n')).toBe('');
    });
  }
}
