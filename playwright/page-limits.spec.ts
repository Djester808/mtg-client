import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { ROUTES, type SnapshotRoute } from './routes';
import { FORUM_POST } from './support/forum-post';
import {
  capture,
  COMMANDER_ROUTE,
  expect,
  fonts,
  openRoute,
  routeFixtures,
  sweepFixtures,
  test,
} from './support/kit';
import { openPage, pageData, type Screen } from './support/page-data';
import { LIMITS, measureLimits, samePanel, type Finding, type Rule } from './support/page-limits';

// One table, one row per main page (MtgEngine#1165): what a page may carry, and the faults it
// already carries. A header that grows over several correct changes, a second purple button, a
// hole in a row or a heading weaker than its text fails here by the name of the limit.
//
// A page keeps LIMITS unless its row says otherwise, with the reason. `known` is not a higher
// limit: it names a fault that is there today, to be filed and repaired. A known fault that is
// gone fails too, so the list only gets shorter.

type Size = '375' | '1280';
type Data = 'normal' | 'full';
type Auth = 'in' | 'out';

interface Known {
  rule: Rule;
  /** Part of the finding's key: a heading's words, a control's name. */
  key: string;
  sizes?: Size[];
  data?: Data;
  auth?: Auth;
  /** What the limit counts today, by size: one more fails, and one fewer asks for a new number. */
  count?: Partial<Record<Size, number>>;
  note: `to file: ${string}`;
}

interface Row {
  page: string;
  /** A screen of support/page-data.ts: measured with its normal and its full data. */
  screen?: Screen;
  route?: SnapshotRoute;
  auth?: Auth[];
  /** The block whose buttons are counted. null: the page has no header, and why. */
  header: string | null;
  noHeader?: string;
  /** Opened from the page before it is measured. */
  open?: { button: RegExp; panel: string };
  /** A limit above LIMITS, never without its reason. */
  higher?: { limit: Partial<typeof LIMITS>; why: string };
  /** What the page must at least show: an empty page passes every limit. */
  atLeast: { controls: number; headings: number; header?: number };
  known?: Known[];
}

const route = (id: string): SnapshotRoute => ROUTES.find((r) => r.id === id)!;
const signIn = (r: SnapshotRoute): SnapshotRoute => ({ ...r, signedIn: true });
const REDESIGN = 'to file: redesign waiting in MtgEngine#1200';
const headings = (keys: string[], note: Known['note'], extra: Partial<Known> = {}): Known[] =>
  keys.map((key) => ({ rule: 'weak-heading', key, note, ...extra }));

// Back counts: it is a button in the header like the others.
const DECK_HEADER: Known[] = [
  {
    rule: 'header-buttons',
    key: 'Add cards',
    count: { '375': 7, '1280': 9 },
    note: 'to file: the deck header carries 7 buttons on a phone and 9 on a desktop',
  },
];

const TABLE: Row[] = [
  {
    page: 'Home',
    route: route('home'),
    header: null,
    noHeader: 'its top block is the search and its filters, not a header of actions',
    atLeast: { controls: 8, headings: 0 },
  },
  {
    page: 'Collections',
    screen: 'collections',
    header: '.list-header',
    atLeast: { controls: 3, headings: 1, header: 2 },
  },
  {
    page: 'A collection',
    screen: 'binder',
    header: '.detail-header',
    atLeast: { controls: 8, headings: 1, header: 7 },
    known: [
      {
        rule: 'header-buttons',
        key: 'Add cards',
        count: { '375': 8, '1280': 8 },
        note: 'to file: the collection header carries 8 buttons',
      },
    ],
  },
  {
    page: 'Decks',
    screen: 'decks',
    header: '.list-header',
    atLeast: { controls: 4, headings: 1, header: 4 },
    known: [
      {
        rule: 'header-buttons',
        key: 'New Deck',
        sizes: ['375'],
        count: { '375': 4 },
        note: 'to file: the Decks header carries 4 buttons on a phone',
      },
    ],
  },
  {
    page: 'A deck',
    screen: 'deck',
    header: '.detail-header',
    atLeast: { controls: 8, headings: 1, header: 7 },
    known: DECK_HEADER,
  },
  {
    page: 'A deck, Commander panel',
    screen: 'deck',
    header: '.detail-header',
    open: { button: /^Commander:/, panel: '.side-panel.is-open' },
    atLeast: { controls: 8, headings: 1, header: 7 },
    known: DECK_HEADER,
  },
  {
    page: 'Commanders',
    route: route('commanders'),
    header: 'header.cl-header',
    atLeast: { controls: 6, headings: 1 },
  },
  {
    page: 'A commander',
    route: COMMANDER_ROUTE,
    header: '.cd-hero',
    atLeast: { controls: 10, headings: 5 },
    known: headings(
      ['Atraxa'],
      'to file: on a phone the commander name is no stronger than the number under it',
      { sizes: ['375'] },
    ),
  },
  {
    page: 'Explore',
    route: { id: 'explore', path: '/community/explore', ready: 'app-explore .explore-search' },
    header: 'header.explore-intro',
    atLeast: { controls: 5, headings: 2 },
  },
  {
    page: 'Community',
    route: route('forum'),
    auth: ['out', 'in'],
    header: 'header.forum-header',
    atLeast: { controls: 8, headings: 2 },
  },
  {
    page: 'A shared deck',
    route: { id: 'forum-post', path: '/forum/' + FORUM_POST, ready: 'app-forum-detail h1' },
    auth: ['out', 'in'],
    header: 'header.detail-header',
    atLeast: { controls: 2, headings: 2, header: 1 },
    known: [
      {
        rule: 'primary',
        key: 'Post Comment',
        auth: 'in',
        count: { '375': 2, '1280': 2 },
        note: 'to file: Copy to My Decks and Post Comment are both purple',
      },
      ...headings(
        ['Mana Curve', 'Card Types', 'Comments'],
        'to file: the shared deck panel headings are 12 px',
      ),
    ],
  },
  {
    page: 'Tools',
    route: route('tools'),
    header: 'header.tools-head',
    atLeast: { controls: 1, headings: 1 },
  },
  {
    page: 'Life counter',
    route: route('life-counter'),
    header: 'header.setup-head',
    atLeast: { controls: 12, headings: 1 },
  },
  {
    page: 'Rules',
    route: route('kb'),
    header: 'header.kb-top',
    atLeast: { controls: 6, headings: 1 },
    known: headings(['MTG Rules'], 'to file: the Rules page title is 13 px and not bold'),
  },
  {
    page: 'Players',
    route: route('players'),
    header: 'header.pl-header',
    atLeast: { controls: 5, headings: 1 },
  },
  {
    page: 'A player profile',
    route: { id: 'profile', path: '/u/other-player', ready: '.up-tabs' },
    auth: ['out', 'in'],
    header: 'header.up-hero',
    atLeast: { controls: 2, headings: 2 },
    known: headings(['Colours played'], 'to file: the profile section heading is 12 px'),
  },
  // Profile, Settings, Security, Sign in and Create account have a redesign waiting
  // (MtgEngine#1200): they are measured as they are today.
  {
    page: 'Profile',
    route: signIn({ id: 'account', path: '/account', ready: '.pe-input' }),
    header: 'header.pe-header',
    atLeast: { controls: 4, headings: 2 },
    known: headings(['Photo', 'About you', 'Only you can see this'], REDESIGN),
  },
  {
    page: 'Settings',
    route: route('settings'),
    header: 'main header',
    atLeast: { controls: 4, headings: 1 },
    // A phone lists the categories alone, with no section heading.
    known: headings(
      ['Accessibility', 'Text size', 'High contrast', 'Reduce motion', 'Reset accessibility'],
      REDESIGN,
      { sizes: ['1280'] },
    ),
  },
  {
    page: 'Security',
    route: signIn({ id: 'security', path: '/account/security', ready: '#deck-privacy' }),
    header: 'main header',
    atLeast: { controls: 6, headings: 4 },
    known: [
      {
        rule: 'primary',
        key: 'Delete my account',
        count: { '375': 5, '1280': 5 },
        note: REDESIGN,
      },
      ...headings(
        [
          'Email verification',
          'Change username',
          'Deck privacy',
          'Change password',
          'Change email',
          'Signed-in devices',
          'Hidden and blocked',
          'Blocked players',
          'Hidden decks and comments',
          'Delete account',
        ],
        REDESIGN,
      ),
    ],
  },
  {
    page: 'Sign in',
    route: route('login'),
    header: null,
    noHeader: 'a lone card with its own title',
    atLeast: { controls: 3, headings: 1 },
  },
  {
    page: 'Create account',
    route: route('register'),
    header: null,
    noHeader: 'a lone card with its own title',
    atLeast: { controls: 3, headings: 1 },
  },
];

const SIZES: Record<string, Size> = { 'se-375': '375', 'desktop-1280': '1280' };

async function openRow(page: Page, row: Row, data: Data, auth: Auth) {
  if (row.screen) {
    await pageData(page, data);
    await openPage(page, row.screen, data);
  } else {
    await fonts(page, 'dejavu');
    await routeFixtures(page);
    await sweepFixtures(page, row.route!.id);
    await openRoute(page, page.context(), { ...row.route!, signedIn: auth === 'in' });
  }
  if (row.open) {
    await page.getByRole('button', { name: row.open.button }).press('Enter');
    await expect(page.locator(row.open.panel)).toBeVisible();
  }
}

/** Findings no known entry covers, and known entries nothing matched. */
function unexpected(found: Finding[], known: Known[], size: Size): string[] {
  const out: string[] = [];
  const hit = new Set<Known>();
  for (const f of found) {
    const entry = known.find((k) => k.rule === f.rule && f.key.includes(k.key));
    if (!entry) {
      out.push(`${f.rule}: ${f.detail} — ${f.key}`);
      continue;
    }
    hit.add(entry);
    const count = entry.count?.[size];
    if (count !== undefined && count !== f.count)
      out.push(`${f.rule}: ${f.count} today, the known fault says ${count} — ${f.key}`);
  }
  for (const k of known)
    if (!hit.has(k)) out.push(`fixed: take it off the list — ${k.rule} "${k.key}" (${k.note})`);
  return out;
}

const applies = (k: Known, size: Size, data: Data, auth: Auth) =>
  (!k.sizes || k.sizes.includes(size)) &&
  (!k.data || k.data === data) &&
  (!k.auth || k.auth === auth);

/** The app's signed-in pages have no signed-out form: `auth` only says more for a public one. */
function authsOf(row: Row): Auth[] {
  if (row.auth) return row.auth;
  return [row.screen || row.route!.signedIn ? 'in' : 'out'];
}

test.describe('page limits', () => {
  test.skip(({}) => !SIZES[test.info().project.name], 'one phone and one desktop');

  for (const row of TABLE)
    for (const data of row.screen ? (['normal', 'full'] as const) : (['normal'] as const))
      for (const auth of authsOf(row)) {
        const title = [row.page, row.screen ? data + ' data' : '', 'signed ' + auth]
          .filter(Boolean)
          .join(', ');
        test(title, async ({ page }, info) => {
          const size = SIZES[info.project.name];
          await openRow(page, row, data, auth);
          const limits = { ...LIMITS, ...row.higher?.limit };
          const { findings, seen } = await measureLimits(page, row.header, limits);
          await capture(page, title);
          expect(seen.controls, 'controls measured').toBeGreaterThanOrEqual(row.atLeast.controls);
          expect(seen.headings, 'headings measured').toBeGreaterThanOrEqual(row.atLeast.headings);
          expect(seen.headerButtons, 'header buttons').toBeGreaterThanOrEqual(
            row.atLeast.header ?? 0,
          );
          // Pressing every header button is the slow part: once per page, with the fuller data.
          let opened: string[] = [];
          const presses = !row.open && (data === 'full' || !row.screen);
          if (row.header && seen.headerButtons > 1 && presses) {
            const pressed = await samePanel(page, row.header, () => openRow(page, row, data, auth));
            findings.push(...pressed.findings);
            opened = pressed.opened;
            if (row.screen === 'deck') expect(opened.length, 'panels opened').toBeGreaterThan(2);
          }
          const report = process.env['LIMITS_REPORT'];
          if (report) {
            mkdirSync(join(report, info.project.name), { recursive: true });
            writeFileSync(
              join(report, info.project.name, title + '.json'),
              JSON.stringify({ findings, seen, opened }, null, 2) + '\n',
            );
          }
          const known = (row.known ?? []).filter((k) => applies(k, size, data, auth));
          expect(unexpected(findings, known, size), `${row.page} at ${size}`).toEqual([]);
        });
      }

  test('a known fault is held to its number and is dropped once repaired', () => {
    const known: Known[] = [
      {
        rule: 'header-buttons',
        key: 'Add',
        count: { '375': 7 },
        note: 'to file: a built example',
      },
    ];
    const found = (count: number): Finding[] => [
      { rule: 'header-buttons', key: 'Back | Add', detail: count + ' buttons', count },
    ];
    expect(unexpected(found(7), known, '375')).toEqual([]);
    expect(unexpected(found(8), known, '375')).toEqual([
      'header-buttons: 8 today, the known fault says 7 — Back | Add',
    ]);
    expect(unexpected([], known, '375')).toEqual([
      'fixed: take it off the list — header-buttons "Add" (to file: a built example)',
    ]);
    expect(unexpected(found(7), [], '375')).toEqual(['header-buttons: 7 buttons — Back | Add']);
  });
});

// Each limit seen to fail, on a built page with that one fault, and seen to pass beside it.
test.describe('page limits can fail', () => {
  test.skip(({}) => !SIZES[test.info().project.name], 'one phone and one desktop');

  const PURPLE = 'background:#b800e0;color:#fff;border:0';
  const built = async (page: Page, body: string, header: string | null = null) => {
    await page.setContent(
      `<style>:root{--accent:#b800e0;--accent-hover:#9800ba}
        body{margin:0;padding:8px;font:14px sans-serif;background:#111;color:#eee}
        button{height:36px;border:1px solid #888;background:#222;color:#eee}
        h2,p{margin:0 0 8px}</style>${body}`,
    );
    const { findings } = await measureLimits(page, header);
    return findings.map((f) => `${f.rule}: ${f.key}`);
  };

  test('primary: a second purple button, and not a chosen option', async ({ page }) => {
    const add = `<button style="${PURPLE}">Add cards</button>`;
    const chosen = `<button role="radio" aria-checked="true" style="${PURPLE}">Main</button>`;
    expect(await built(page, add + chosen)).toEqual([]);
    expect(await built(page, add + `<button style="${PURPLE}">Publish</button>`)).toEqual([
      'primary: Add cards | Publish',
    ]);
  });

  test('header-buttons: one over the limit of the size', async ({ page }, info) => {
    const most = SIZES[info.project.name] === '375' ? 3 : 6;
    const header = (n: number) =>
      '<header>' +
      Array.from({ length: n }, (_, i) => `<button>b${i}</button>`).join('') +
      '</header>';
    expect(await built(page, header(most), 'header')).toEqual([]);
    expect((await built(page, header(most + 1), 'header'))[0]).toContain('header-buttons: b0');
  });

  test('header-buttons: the deck header before mtg-client#424', async ({ page }, info) => {
    // deck-detail.component.html at 1f159bac, the commit before mtg-client#424: a phone left
    // out Rename and the tag summary.
    const phone = SIZES[info.project.name] === '375';
    const names = ['Back to decks', 'Set a cover image', 'Commander · 5 to fix', 'Insights'].concat(
      phone
        ? ['Commander: Brinelin, the Moon Kraken', 'More', 'Add cards']
        : ['Rename deck', '+30 tags', 'Commander: Brinelin, the Moon Kraken', 'More', 'Add cards'],
    );
    const old =
      '<header style="display:flex;flex-wrap:wrap;gap:8px">' +
      names
        .map((n) => `<button${n === 'Add cards' ? ` style="${PURPLE}"` : ''}>${n}</button>`)
        .join('') +
      '</header>';
    await built(page, old, 'header');
    const { findings } = await measureLimits(page, 'header');
    expect(findings).toEqual([
      expect.objectContaining({ rule: 'header-buttons', count: phone ? 7 : 9 }),
    ]);
  });

  test('same-panel: two header buttons that open one panel', async ({ page }) => {
    const markup = (second: string) => `<header>
        <button onclick="p.hidden=false">Rules</button>
        <button onclick="${second}.hidden=false">Status</button>
      </header>
      <aside id="p" hidden aria-label="Deck rules">rules</aside>
      <aside id="q" hidden aria-label="Deck status">status</aside>
      <script>addEventListener('keydown', e => { if (e.key === 'Escape') p.hidden = q.hidden = true })</script>`;
    const press = async (second: string) => {
      await built(page, markup(second), 'header');
      const { findings } = await samePanel(page, 'header', async () => {
        await built(page, markup(second), 'header');
      });
      return findings.map((f) => `${f.rule}: ${f.key}`);
    };
    expect(await press('q')).toEqual([]);
    expect(await press('p')).toEqual(['same-panel: Rules | Status']);
  });

  test('empty-strip: a hole in a row, and not left and right groups', async ({ page }) => {
    const row = (justify: string, extra = '') =>
      `<div style="display:flex;width:100%;justify-content:${justify}">
        <button style="width:15%">Sort</button>
        <button style="width:15%;${extra}">View</button></div>`;
    expect(await built(page, row('space-between'))).toEqual([]);
    expect(await built(page, row('flex-start', 'margin-left:50%'))).toEqual([
      'empty-strip: Sort | View',
    ]);
    // Words in the gap fill it: it is not an empty strip.
    const titled = row('flex-start').replace(
      '</button>',
      '</button><span style="flex:1">A title that runs the whole way across to it</span>',
    );
    expect(await built(page, titled)).toEqual([]);
  });

  test('empty-panel: a narrow column that wraps in an empty panel', async ({ page }) => {
    const panel = (column: number, words: string) =>
      `<section aria-label="Notes" style="width:100%;height:400px;background:#333">
        <p style="width:${column}px">${words}</p></section>`;
    const words = 'one two three four five six seven eight nine';
    // Air alone is no fault: nothing is squeezed.
    expect(await built(page, panel(340, 'Short'))).toEqual([]);
    expect(await built(page, panel(60, words))).toEqual(['empty-panel: Notes']);
    const scroller = `<section aria-label="Log" style="width:100%;height:400px;background:#333">
      <div style="width:80px;height:40px;overflow:auto">${words} ${words}</div></section>`;
    expect(await built(page, scroller)).toEqual(['empty-panel: Log']);
  });

  test('weak-heading: as small and light as its text, or under 14 px', async ({ page }) => {
    const pair = (heading: string, text = 'font-size:14px') =>
      `<div><h2 style="${heading}">Photo</h2><p style="${text}">Resized on this device.</p></div>`;
    expect(await built(page, pair('font-size:14px;font-weight:700'))).toEqual([]);
    expect(await built(page, pair('font-size:18px;font-weight:400'))).toEqual([]);
    const weak = ['weak-heading: Photo'];
    expect(await built(page, pair('font-size:14px;font-weight:400'))).toEqual(weak);
    expect(await built(page, pair('font-size:12px;font-weight:700', 'font-size:11px'))).toEqual(
      weak,
    );
    // Found by role, whatever it is made of.
    const role =
      '<div><div role="heading" aria-level="2" style="font-size:12px">Photo</div><p>Text</p></div>';
    expect(await built(page, role)).toEqual(weak);
  });
});
