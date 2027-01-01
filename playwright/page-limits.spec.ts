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

/** One allowed finding: a second one on the page, or the same one grown worse, fails. */
interface Known {
  rule: Rule;
  /** The finding's whole key: the heading's words, or every button the rule counted. */
  key: string;
  /** A heading's size and weight today. */
  font?: string;
  sizes?: Size[];
  auth?: Auth;
  /** The issue that holds the fault. */
  note: `MtgEngine#${number}${string}`;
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
const REDESIGN = 'MtgEngine#1200: redesign waiting';
const WEAK = 'MtgEngine#1205';
const headings = (
  keys: string[],
  font: string,
  note: Known['note'],
  extra: Partial<Known> = {},
): Known[] => keys.map((key) => ({ rule: 'weak-heading', key, font, note, ...extra }));

/** The collection and deck headers of a phone carry five commands by the owner's choice. */
const APPROVED_HEADER: Row['higher'] = {
  limit: { headerButtons: { phone: 5, desktop: 6 } },
  why: 'header approved by the owner, 2026-12-28; may not grow',
};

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
    atLeast: { controls: 3, headings: 1, header: 1 },
  },
  {
    page: 'A collection',
    screen: 'binder',
    header: '.detail-header',
    atLeast: { controls: 8, headings: 1, header: 5 },
    higher: APPROVED_HEADER,
  },
  {
    page: 'Decks',
    screen: 'decks',
    header: '.list-header',
    atLeast: { controls: 4, headings: 1, header: 3 },
  },
  {
    page: 'A deck',
    screen: 'deck',
    header: '.detail-header',
    atLeast: { controls: 8, headings: 1, header: 5 },
    higher: APPROVED_HEADER,
  },
  {
    page: 'A deck, Commander panel',
    screen: 'deck',
    header: '.detail-header',
    open: { button: /^Commander:/, panel: '.side-panel.is-open' },
    atLeast: { controls: 8, headings: 1, header: 5 },
    higher: APPROVED_HEADER,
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
    known: headings(["Atraxa, Praetors' Voice"], '25.6 px 700', WEAK, { sizes: ['375'] }),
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
    atLeast: { controls: 2, headings: 2 },
    known: [...headings(['Mana Curve', 'Card Types', 'Comments 0'], '12 px 700', WEAK)],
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
    known: headings(['MTG Rules'], '13 px 400', WEAK),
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
    known: headings(['Colours played'], '12 px 700', WEAK),
  },
  // Profile, Settings, Security, Sign in and Create account have a redesign waiting
  // (MtgEngine#1200): they are measured as they are today.
  {
    page: 'Profile',
    route: signIn({ id: 'account', path: '/account', ready: '.pe-input' }),
    header: 'header.pe-header',
    atLeast: { controls: 4, headings: 2 },
    known: headings(['Photo', 'About you', 'Only you can see this'], '12 px 700', REDESIGN),
  },
  {
    page: 'Settings',
    route: route('settings'),
    header: 'main header',
    atLeast: { controls: 4, headings: 1 },
    // A phone lists the categories alone, with no section heading.
    known: headings(
      ['Accessibility', 'Text size', 'High contrast', 'Reduce motion', 'Reset accessibility'],
      '12 px 700',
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
      ...headings(
        [
          'Email verification',
          'Change username',
          'Deck privacy',
          'Change password',
          'Change email',
          'Signed-in devices',
          'Hidden and blocked',
          'Delete account',
        ],
        '12 px 700',
        REDESIGN,
      ),
      ...headings(['Blocked players', 'Hidden decks and comments'], '13 px 700', REDESIGN),
    ],
  },
  {
    page: 'Build with AI',
    route: signIn({ id: 'deck-build', path: '/deck/build', ready: '.ab-title' }),
    header: null,
    noHeader: 'a form under its own title',
    atLeast: { controls: 2, headings: 1 },
  },
  {
    page: 'Recover account',
    route: { id: 'recover', path: '/recover-account', ready: '#recovery-email' },
    header: null,
    noHeader: 'a lone card with its own title',
    atLeast: { controls: 2, headings: 1 },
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
function unexpected(found: Finding[], known: Known[]): string[] {
  const out: string[] = [];
  const left = [...known];
  for (const f of found) {
    // Each entry covers one finding.
    const at = left.findIndex(
      (k) => k.rule === f.rule && k.key === f.key && (!k.font || f.detail.startsWith(k.font + ',')),
    );
    if (at < 0) out.push(`${f.rule}: ${f.detail} — ${f.key}`);
    else left.splice(at, 1);
  }
  for (const k of left)
    out.push(`fixed or changed: take it off the list — ${k.rule} "${k.key}" (${k.note})`);
  return out;
}

const applies = (k: Known, size: Size, auth: Auth) =>
  (!k.sizes || k.sizes.includes(size)) && (!k.auth || k.auth === auth);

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
          const known = (row.known ?? []).filter((k) => applies(k, size, auth));
          expect(unexpected(findings, known), `${row.page} at ${size}`).toEqual([]);
        });
      }

  test('a known fault covers only itself and is dropped once repaired', () => {
    const note = 'MtgEngine#1: a built example' as const;
    const two: Known[] = [{ rule: 'primary', key: 'Copy | Post', note }];
    const primary = (key: string): Finding => ({ rule: 'primary', key, detail: 'two' });
    expect(unexpected([primary('Copy | Post')], two)).toEqual([]);
    // Another button in a listed one's place, or one more.
    expect(unexpected([primary('Share | Post')], two)).toEqual([
      'primary: two — Share | Post',
      'fixed or changed: take it off the list — primary "Copy | Post" (' + note + ')',
    ]);
    const small = headings(['Photo'], '12 px 700', note);
    const photo = (font: string, key = 'Photo'): Finding => ({
      rule: 'weak-heading',
      key,
      detail: font + ', over 13 px 600',
    });
    expect(unexpected([photo('12 px 700')], small)).toEqual([]);
    expect(unexpected([photo('11 px 700')], small)).toHaveLength(2);
    expect(unexpected([photo('12 px 700'), photo('12 px 700')], small)).toHaveLength(1);
    expect(unexpected([photo('12 px 700', 'Photo credit')], small)).toHaveLength(2);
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

  test('header-buttons: the deck header of 2026-12-30', async ({ page }, info) => {
    // deck-detail.component.html at f3a48c37, the header MtgEngine#1165 was filed about: a
    // phone had no Commander button and no Publish. The name block's controls do not count.
    const phone = SIZES[info.project.name] === '375';
    const button = (n: string, cls = '') => `<button class="${cls}">${n}</button>`;
    const commands = ['Commander format', '5 to fix', 'Insights', 'More', 'Add cards'];
    if (!phone) commands.push('Commander: Brinelin', 'Publish');
    const old =
      '<header style="display:flex;flex-wrap:wrap;gap:8px">' +
      button('Decks', 'back-btn') +
      button('Cover', 'header-cover') +
      `<div class="deck-identity">${button('Rename deck')}${button('+ tag')}</div>` +
      commands.map((n) => button(n)).join('') +
      '</header>';
    await built(page, old, 'header');
    const { findings } = await measureLimits(page, 'header');
    expect(findings.map((f) => `${f.rule}: ${f.detail}`)).toEqual([
      `header-buttons: ${phone ? '5 buttons in the header, 3' : '7 buttons in the header, 6'} allowed`,
    ]);
  });

  test('primary: not a button that cannot be pressed here, but a submit and a toggle off', async ({
    page,
  }) => {
    const add = `<button style="${PURPLE}">Add</button>`;
    const other = (attrs: string, name = 'Save') =>
      `<button ${attrs} style="${PURPLE}">${name}</button>`;
    const unseen =
      other('disabled') +
      other('aria-disabled="true"') +
      `<div role="status">${other('', 'Undo')}</div>` +
      `<button style="${PURPLE};position:fixed;left:-300px">Drawer</button>` +
      other('aria-pressed="true"', 'On');
    expect(await built(page, add + unseen)).toEqual([]);
    expect(await built(page, add + other('aria-pressed="false"', 'Off'))).toEqual([
      'primary: Add | Off',
    ]);
    expect(await built(page, add + other('aria-expanded="true"', 'More'))).toEqual([
      'primary: Add | More',
    ]);
    const shaded = `<button style="background:linear-gradient(#b800e0,#9800ba)">Go</button>`;
    expect(await built(page, add + shaded)).toEqual(['primary: Add | Go']);
    const submit = `<input type="submit" value="Send" style="${PURPLE}">`;
    expect(await built(page, add + submit)).toEqual(['primary: Add | Send']);
  });

  test('header-buttons: a link counts when it is drawn as a button', async ({ page }, info) => {
    const most = SIZES[info.project.name] === '375' ? 3 : 6;
    const header = (link: string) =>
      '<header>' + '<button>b</button>'.repeat(most) + `<a href="#" ${link}>go</a></header>`;
    const over = async (link: string) => (await built(page, header(link), 'header')).length;
    expect(await over('')).toBe(0);
    expect(await over('style="background:#444"')).toBe(1);
    expect(await over('style="border:1px solid #888"')).toBe(1);
  });

  test('empty-panel: a sheet is a panel at any size, the page ground is none', async ({ page }) => {
    const cover = (tag: string, attrs = '') =>
      `<${tag} ${attrs} aria-label="Sheet" style="position:fixed;inset:0;background:#333">
        <p style="width:60px">one two three four five six</p></${tag}>`;
    expect(await built(page, cover('div'))).toEqual([]);
    expect(await built(page, cover('aside'))).toEqual(['empty-panel: Sheet']);
    expect(await built(page, cover('div', 'role="dialog"'))).toEqual(['empty-panel: Sheet']);
  });

  test('empty-panel: a cut name in an empty panel, and no fault in a full one', async ({
    page,
  }) => {
    const panel = (body: string, size = 'width:100%;height:400px') =>
      `<section aria-label="Card" style="${size};background:#333">${body}</section>`;
    // One line of text with no space round it, so only the cut can report it.
    const style = 'width:60px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis';
    const cut = `<div style="${style}">Brinelin, the Moon Kraken</div>`;
    expect(await built(page, panel(cut))).toEqual(['empty-panel: Card']);
    const [finding] = (await measureLimits(page, null)).findings;
    expect(finding.detail).toContain('and a name is cut');
    // The same wrapped words in a panel that a button fills.
    const full = `<p style="width:60px">one two three four</p>
      <button style="display:block;width:210px;height:80px">Go</button>`;
    expect(await built(page, panel(full, 'width:220px;height:160px'))).toEqual([]);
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

  test('same-panel: two buttons with one name, and a press writes nothing', async ({ page }) => {
    const sent: string[] = [];
    await page.route('**/api/**', (r) => {
      sent.push(r.request().method());
      return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: {} });
    });
    const call = (method: string) => `fetch('http://limits.test/api/decks',{method:'${method}'})`;
    const markup = `<header>
        <button onclick="p.hidden=false;${call('POST')}">Status</button>
        <button onclick="p.hidden=false;${call('GET')}">Status</button>
      </header>
      <aside id="p" hidden aria-label="Deck status">status</aside>
      <script>addEventListener('keydown', e => { if (e.key === 'Escape') p.hidden = true })</script>`;
    await built(page, markup, 'header');
    const { findings } = await samePanel(page, 'header', async () => {
      await built(page, markup, 'header');
    });
    expect(findings.map((f) => f.key)).toEqual(['Status | Status']);
    expect(sent).toEqual(['GET']);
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
    // Words in the gap fill it. The second button stops short of the right edge, so only the
    // words keep this row from being reported.
    const gap = (filler: string) => row('flex-start').replace('</button>', '</button>' + filler);
    expect(await built(page, gap('<span style="width:50%">Words</span>'))).toEqual([]);
    expect(await built(page, gap('<span style="width:50%"></span>'))).toEqual([
      'empty-strip: Sort | View',
    ]);
    // A wrapper with no box of its own is not the row.
    const wrapped = `<div style="display:flex;width:100%"><div style="display:contents">
      <button style="width:15%">Sort</button>
      <button style="width:15%;margin-left:50%">View</button></div></div>`;
    expect(await built(page, wrapped)).toEqual(['empty-strip: Sort | View']);
  });

  test('empty-panel: a narrow column that wraps in an empty panel', async ({ page }) => {
    const panel = (column: number, words: string) =>
      `<section aria-label="Notes" style="width:100%;height:400px;background:#333">
        <p style="width:${column}px">${words}</p></section>`;
    const words = 'one two three four five six seven eight nine';
    // Air alone is no fault: nothing is squeezed.
    expect(await built(page, panel(340, 'Short'))).toEqual([]);
    expect(await built(page, panel(60, words))).toEqual(['empty-panel: Notes']);
    // Nothing here wraps: only the scroll squeezes it.
    const scroller = `<section aria-label="Log" style="width:100%;height:400px;background:#333">
      <div style="width:80px;height:40px;overflow:auto"><div style="height:200px">x</div></div></section>`;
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
    // A drawn initial, and a second heading, are not the text under the first one.
    const strong = (tag: string, words: string) =>
      `<${tag} style="font:700 16px sans-serif;margin:0">${words}</${tag}>`;
    const between = (middle: string) =>
      `<div>${strong('h2', 'Photo')}${middle}<p>Resized on this device.</p></div>`;
    const initial = '<div aria-hidden="true" style="font:700 30px sans-serif">F</div>';
    expect(await built(page, between(initial))).toEqual([]);
    expect(await built(page, between(strong('h3', 'Crop')))).toEqual([]);
    // Bare text, in a parent that starts above the heading.
    const bare =
      '<div><h2 style="font:400 14px sans-serif">Photo</h2>Resized on this device.</div>';
    expect(await built(page, bare)).toEqual(weak);
  });
});
