import type { BrowserContext } from '@playwright/test';
import { WORST_CASE } from './route-fixtures';

/** The life counter as a seeded table opens it: on the grid of panels, not the setup screen. */
export const LIFE_TABLE = { id: 'life-counter', path: '/tools/life-counter', ready: '.lc-grid' };

/** What `seedTable` can set besides the number of seats and how rich the table is. */
export interface TableOptions {
  /** Seat hues, in seat order, repeated to fill the table. Default: the six the type-floor spec shipped with. */
  hues?: number[];
  /** Seats (1-based) that get a white backdrop picture, the lightest thing a wash can lie over. */
  art?: number[];
}

/**
 * A table the way a game leaves one. Rich: seat 1 is signed in and holds poison, energy and a
 * commander's damage (three chips), seat 2 is out on life, seat 3 is out on poison, and the rest
 * are plain. Lean: seat 1 is signed in with poison, and nobody is out. Written where the app reads
 * it, before the page loads.
 */
export async function seedTable(
  context: BrowserContext,
  seats: number,
  rich = true,
  options: TableOptions = {},
) {
  await context.addInitScript(
    ({ seats: n, names, rich, hues, art }) => {
      const id = (i: number) => `seat-${i + 1}`;
      const state = {
        startingLife: 40,
        startedAt: '2026-06-15T16:00:00.000Z',
        recorded: false,
        clientMatchId: 'life-table',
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
          hue: hues[i % hues.length],
          out: false,
          lossReason: 'Unspecified',
        })),
      };
      localStorage.setItem('mtg.life-counter.state.v1', JSON.stringify(state));
      if (art.length) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 16;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, 16, 16);
        for (const seat of art)
          localStorage.setItem(`mtg.life-counter.art.v1.${id(seat - 1)}`, canvas.toDataURL());
      }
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
    {
      seats,
      names: WORST_CASE.seatNames,
      rich,
      hues: options.hues ?? [42, 205, 145, 0, 275, 25],
      art: options.art ?? [],
    },
  );
}
