import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';

/**
 * Answers one list endpoint with `count` tiles cloned from its fixture. A page route is
 * matched before the context's `isolate` catch-all, so this wins. The shipped fixtures hold
 * two tiles, which never scroll, and a tile menu's placement only shows when a tile sits at
 * the top or the foot of a scrolled list. Ids and names are numbered so every tile and every
 * `aria-label` is distinct.
 */
export async function answerWithLongList(
  page: Page,
  endpoint: '/api/collections' | '/api/decks',
  fixture: 'collections.json' | 'decks.json',
  count: number,
): Promise<void> {
  const seed = JSON.parse(readFileSync(join(__dirname, '..', 'fixtures', fixture), 'utf8')) as {
    id: string;
    name: string;
  }[];
  const body = JSON.stringify(longList(seed, count));
  await page.route(
    (url) => url.pathname === endpoint,
    (route) => route.fulfill({ contentType: 'application/json', body }),
  );
}

/** Keep ids the same length even past tile 99. */
export function longList<T extends { id: string; name: string }>(seed: T[], count: number) {
  return Array.from({ length: count }, (_, i) => {
    const from = seed[i % seed.length];
    const n = String(i + 1).padStart(2, '0');
    return { ...from, id: from.id.slice(0, -n.length) + n, name: `${from.name} ${n}` };
  });
}
