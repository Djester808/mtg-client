import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Route } from '@playwright/test';

const FIXTURES = join(__dirname, '..', 'fixtures');
const fixture = (name: string): string => readFileSync(join(FIXTURES, name), 'utf8');
const PLACEHOLDER_PNG = readFileSync(join(FIXTURES, 'placeholder.png'));

/** Every API call a snapshotted route makes, answered from a fixture file. */
interface ApiAnswer {
  method: 'GET' | 'POST';
  path: RegExp;
  fixture: string;
}

const API: ApiAnswer[] = [
  // Boot: card text keyword links (app.config APP_INITIALIZER).
  { method: 'GET', path: /^\/api\/rules\/keyword-links$/, fixture: 'keyword-links.json' },
  { method: 'GET', path: /^\/api\/rules$/, fixture: 'rules-index.json' },
  { method: 'GET', path: /^\/api\/forum$/, fixture: 'forum-posts.json' },
  { method: 'GET', path: /^\/api\/commanders$/, fixture: 'commanders.json' },
  // A typed query on the Commander Hub (search-field-room.spec.ts): the same shape, so the
  // list and its search field come back once the search has loaded.
  { method: 'GET', path: /^\/api\/commanders\/search$/, fixture: 'commanders.json' },
  { method: 'GET', path: /^\/api\/users$/, fixture: 'players.json' },
  { method: 'GET', path: /^\/api\/collections$/, fixture: 'collections.json' },
  { method: 'GET', path: /^\/api\/collections\/languages$/, fixture: 'card-languages.json' },
  { method: 'GET', path: /^\/api\/storage-locations$/, fixture: 'storage-locations.json' },
  { method: 'GET', path: /^\/api\/cards\/sets$/, fixture: 'card-sets.json' },
  { method: 'GET', path: /^\/api\/decks$/, fixture: 'decks.json' },
  { method: 'GET', path: /^\/api\/decks\/folders$/, fixture: 'deck-folders.json' },
  // A collection's cards and a deck's page (offline-lists.spec.ts). The query is a read
  // with its filters in the body.
  {
    method: 'POST',
    path: /^\/api\/collections\/[^/]+\/query$/,
    fixture: 'collection-detail.json',
  },
  { method: 'GET', path: /^\/api\/decks\/[^/]+$/, fixture: 'deck-detail.json' },
  // Signed in: the navbar's avatar.
  { method: 'GET', path: /^\/api\/profile\/me$/, fixture: 'my-profile.json' },
  // Signed in: the email verification status. Verified, so no banner sits over the pages.
  { method: 'GET', path: /^\/api\/account$/, fixture: 'account.json' },
  // A player's avatar. The API serves it from its own origin (ProfileService.AvatarUrl).
  { method: 'GET', path: /^\/api\/users\/[^/]+\/avatar$/, fixture: 'placeholder.png' },
];

/** The request lines nobody answered. The spec fails on any entry, naming each. */
export interface ApiLedger {
  unmatched: string[];
}

function isLocal(url: URL): boolean {
  return url.hostname === 'localhost' || url.hostname === '127.0.0.1';
}

async function answerApi(route: Route, url: URL, ledger: ApiLedger): Promise<void> {
  const method = route.request().method();
  const hit = API.find((a) => a.method === method && a.path.test(url.pathname));
  if (!hit) {
    ledger.unmatched.push(`${method} ${url.pathname}${url.search}`);
    await route.fulfill({ status: 501, contentType: 'application/json', body: '{}' });
    return;
  }
  if (hit.fixture.endsWith('.png'))
    await route.fulfill({
      contentType: 'image/png',
      body: readFileSync(join(FIXTURES, hit.fixture)),
    });
  else await route.fulfill({ contentType: 'application/json', body: fixture(hit.fixture) });
}

/** One ledger per context, so the kit's `api` fixture and `openRoute` share the same one. */
const ledgers = new WeakMap<BrowserContext, ApiLedger>();

/**
 * Cuts the page off from everything but the dev server: /api from fixtures, any other
 * host's image as one placeholder, any other host's anything-else aborted. A second call on
 * the same context returns the first call's ledger and adds no second route.
 */
export async function isolate(context: BrowserContext): Promise<ApiLedger> {
  const known = ledgers.get(context);
  if (known) return known;
  const ledger: ApiLedger = { unmatched: [] };
  ledgers.set(context, ledger);
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (isLocal(url) && url.pathname.startsWith('/api/')) return answerApi(route, url, ledger);
    if (isLocal(url)) return route.fallback();
    if (route.request().resourceType() === 'image')
      return route.fulfill({ status: 200, contentType: 'image/png', body: PLACEHOLDER_PNG });
    return route.abort('blockedbyclient');
  });
  return ledger;
}
