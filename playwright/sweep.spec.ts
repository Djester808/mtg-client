import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test as unit, type Page } from '@playwright/test';
import deck from './fixtures/deck-detail.json';
import { ROUTES, type SnapshotRoute } from './routes';
import { FORUM_POST } from './support/forum-post';
import {
  COMMANDER_ROUTE,
  DIALOG_NAMES,
  dialogScreen,
  expect,
  findContrast,
  findHorizontalScroll,
  findInteractions,
  findSmallText,
  findTextLayout,
  fonts,
  openDialog,
  openRoute,
  openScreen,
  routeFixtures,
  settle,
  sweepFixtures,
  test,
  textScale,
  type DialogName,
} from './support/kit';
import { KNOWN, type Check, type Known, type Size } from './sweep-known';

const routes: SnapshotRoute[] = [
  ...ROUTES,
  {
    id: 'deck-detail',
    path: '/deck/' + deck.id,
    ready: '.detail-header .back-btn',
    signedIn: true,
  },
  COMMANDER_ROUTE,
  { id: 'forum-post', path: '/forum/' + FORUM_POST, ready: '.copy-deck-btn', signedIn: true },
  { id: 'explore', path: '/community/explore', ready: 'app-explore .explore-search' },
  { id: 'account', path: '/account', ready: '.pe-input', signedIn: true },
  { id: 'profile', path: '/u/other-player', ready: '.up-tabs', signedIn: true },
  { id: 'security', path: '/account/security', ready: '#deck-privacy', signedIn: true },
  { id: 'builder', path: '/deck/build', ready: '.ab-color', signedIn: true },
  { id: 'not-found', path: '/missing-page', ready: 'app-not-found' },
];
interface Screen {
  id: string;
  route?: SnapshotRoute;
  dialog?: DialogName;
  panel?: { trigger: string; scope: string };
}
const screens: Screen[] = [
  ...routes.map((route) => ({ id: route.id, route })),
  { id: 'binder' },
  { id: 'Insights', panel: { trigger: '.insights-btn', scope: '.collection-insights' } },
  { id: 'Add cards', panel: { trigger: '.add-btn', scope: 'app-card-search-panel.is-open' } },
  ...DIALOG_NAMES.map((dialog) => ({ id: dialog, dialog })),
];
const sizes: Record<string, Size> = { 'se-375': '375', 'desktop-1280': '1280' };

interface Finding {
  check: Check;
  key: string;
  detail: string;
}
function findings(check: Check, lines: string[]): Finding[] {
  return lines.map((line) => {
    const at = line.indexOf('\t');
    // Tailwind utility classes can contain literal sizes. Leave those out of the key.
    const key = line.slice(0, at).replace(/\.[^\s."]*\[[^\]]*px[^\]]*\]/g, '');
    return { check, key: check + ' ' + key, detail: line.slice(at + 1) };
  });
}

function screensOf({ screen }: Known) {
  return typeof screen === 'string' ? [screen] : screen;
}

function errors(screen: string, size: Size, found: Finding[], list: Known[]) {
  const entries = list.filter(
    (e) => screensOf(e).includes(screen) && (!e.sizes || e.sizes.includes(size)),
  );
  const matched = new Set<Known>();
  const errors: string[] = [];
  for (const f of found) {
    const hits = entries.filter(
      (e) =>
        e.check === f.check &&
        (typeof e.match === 'string' ? f.key.includes(e.match) : f.key.search(e.match) !== -1),
    );
    if (!hits.length) errors.push(f.key + ' — ' + f.detail);
    for (const hit of hits) matched.add(hit);
  }
  for (const entry of entries)
    if (!matched.has(entry))
      errors.push(`fixed: remove it from the list — #${entry.issue} ${entry.check} ${entry.match}`);
  return errors;
}

// A plant lives only in this test document. A dialog gets its own scrolling
// box, since overflow behind it says nothing about the dialog.
async function plant(page: Page, scope: string, kind: string) {
  const examples: Record<Check, string> = {
    small: '<span style="font-size:11px">Small plant</span>',
    faint: '<span style="color:#949494">Faint plant</span>',
    cut: '<div style="width:12px;overflow:hidden;white-space:nowrap">Cut name</div>',
    overlap:
      '<div style="display:grid"><span style="grid-area:1/1">Over</span><span style="grid-area:1/1">Under</span></div>',
    sideways: '<div style="width:80px;overflow:auto"><div style="width:100px">Wide</div></div>',
    scrollbar:
      '<button type="button">Hover</button><div style="width:80px;height:20px;overflow:auto"><div></div></div>',
    samestate: '<button type="button" aria-pressed="false">Toggle plant</button>',
  };
  if (!Object.hasOwn(examples, kind)) throw new Error('Unknown SWEEP_PLANT ' + kind);
  if (kind === 'scrollbar')
    await page.addStyleTag({
      content: '.sweep-plant button:hover + div > div { width:100px;height:1px }',
    });
  await page.evaluate(
    ({ scope, kind, html }) => {
      const host = document.querySelector(scope)!;
      const el = document.createElement('div');
      el.className = 'sweep-plant';
      el.style.cssText =
        'position:fixed;left:16px;top:64px;z-index:2147483647;background:white;color:black;font:16px/1.25 sans-serif';
      el.innerHTML = html;
      if (kind === 'sideways' && scope === 'body') {
        const main = document.querySelector('main.app-content') ?? document.body;
        if (getComputedStyle(main).position === 'static')
          (main as HTMLElement).style.position = 'relative';
        el.style.cssText =
          'position:absolute;left:0;top:0;height:1px;pointer-events:none;width:' +
          (main.clientWidth + 20) +
          'px';
        el.replaceChildren();
        main.append(el);
      } else host.append(el);
      const button = el.querySelector('button');
      if (button) {
        button.style.cssText =
          'all:initial!important;display:block!important;font:16px sans-serif!important;padding:6px!important';
        if (kind === 'samestate')
          button.onclick = () =>
            button.setAttribute(
              'aria-pressed',
              String(button.getAttribute('aria-pressed') !== 'true'),
            );
      }
    },
    { scope, kind, html: examples[kind as Check] },
  );
}

const rails = ['.token-rail', '.modal-compact-name', '.modal-drag-name', '.up-rail'];
const pictures = [
  { host: '.cd-hero', layer: '.cd-hero-bg', grey: 255 },
  { host: '.post-cover', layer: ':scope', grey: 255 },
  { host: '.card-tile', layer: '.ct-art', grey: 255 },
  { host: '.modal-art', layer: '.modal-card-img', grey: 255 },
  { host: '.chip-thumb', layer: ':scope', grey: 255 },
];

test.use({ trace: 'off' });
test.describe('main screen sweep', () => {
  test.skip(({}) => !sizes[test.info().project.name], 'one phone and one desktop');

  unit('every known failure names a screen and an issue', () => {
    const ids = screens.map((s) => s.id);
    expect(new Set(ids.map((id) => id.toLowerCase())).size).toBe(ids.length);
    for (const entry of KNOWN) {
      expect(screensOf(entry).length).toBeGreaterThan(0);
      for (const screen of screensOf(entry)) expect(ids).toContain(screen);
      expect(Number.isInteger(entry.issue) && entry.issue > 0).toBe(true);
      if (entry.sizes) expect(entry.sizes.length).toBeGreaterThan(0);
    }
  });
  unit('shared entries require a hit on each listed screen independently', () => {
    const list: Known[] = [
      {
        screen: ['home', 'login'],
        check: 'small',
        match: 'a.nav-link "',
        issue: 797,
        sizes: ['1280'],
      },
    ];
    const found = findings('small', ['a.nav-link "Home"\t11 px']);
    expect(errors('home', '1280', found, list)).toEqual([]);
    expect(errors('login', '1280', [], list)).toEqual([
      'fixed: remove it from the list — #797 small a.nav-link "',
    ]);
    for (const [screen, size] of [
      ['login', '375'],
      ['deck', '1280'],
    ] as const)
      expect(errors(screen, size, found, list)).toEqual(['small a.nav-link "Home" — 11 px']);
  });

  unit('the format exception covers its own label and menu rows only', () => {
    const menu = 'button.format-btn.has-format "PAU: Pauper format" open ';
    const rows = findings('cut', [
      menu + 'button.format-menu-item "No Format" past edge\t449',
      menu + 'button.format-menu-item-extra "New" past edge\t449',
    ]);
    const menuEntries = KNOWN.filter((e) => e.issue === 803);
    const unexpected = errors('deck-detail', '375', rows, menuEntries).filter(
      (s) => !s.startsWith('fixed:'),
    );
    expect(unexpected).toEqual([
      'cut ' + menu + 'button.format-menu-item-extra "New" past edge — 449',
    ]);
    expect(
      errors(
        'deck-detail',
        '1280',
        findings('small', ['button.format-btn.has-format "PAU"\t11 px']),
        KNOWN.filter((e) => e.issue === 785),
      ),
    ).toEqual([]);
  });

  unit('only keys match, and a fix is due on each listed size', () => {
    const found = findings('small', ['p "Name"\t11 px']);
    const entry: Known = { screen: 'home', check: 'small', match: /Name/, issue: 771 };
    const list: Known[] = [entry, { ...entry, match: '11 px', sizes: ['375'] }];
    expect(errors('home', '375', found, list)).toEqual([
      'fixed: remove it from the list — #771 small 11 px',
    ]);
    expect(errors('home', '1280', found, list)).toEqual([]);
    expect(errors('login', '375', found, list)).toEqual(['small p "Name" — 11 px']);
    expect(errors('home', '375', found, [{ ...entry, match: 'p "Name"' }])).toEqual([]);
  });

  unit('interaction discovery includes controls revealed by the next render', async ({ page }) => {
    await page.setContent(`<main style="opacity:0">
      <button class="insights-btn">Insights</button><button disabled>Export</button>
    </main>`);
    await expect(page.locator('.insights-btn')).toBeVisible();
    await page.evaluate(() => {
      document.addEventListener('focusin', (event) => {
        if (event.target instanceof HTMLButtonElement) event.target.dataset['visited'] = 'true';
      });
      const main = document.querySelector('main')!;
      const loading = main.animate([{ opacity: 0 }, { opacity: 0 }], 150);
      void loading.finished.then(() =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            main.style.opacity = '1';
            main.querySelector('button:disabled')!.removeAttribute('disabled');
          }),
        ),
      );
    });
    await findInteractions(page, 'main');
    expect(await page.locator('[data-visited]').allTextContents()).toEqual(['Insights', 'Export']);
  });

  for (const { id, route, dialog, panel } of screens) {
    test(id, async ({ page, context }, info) => {
      const size = sizes[info.project.name];
      const scope = panel?.scope ?? (dialog ? '[data-sweep-dialog]' : 'body');
      await fonts(page, 'dejavu');
      if (route) await routeFixtures(page);
      await sweepFixtures(page, id);
      const open = async () => {
        // Build in the View sheet persists a different landing layout. A replay
        // needs the same empty store as the first visit (signIn seeds it again).
        if (page.url() !== 'about:blank')
          await page.evaluate(() => {
            localStorage.clear();
            sessionStorage.clear();
          });
        if (route) await openRoute(page, context, route);
        else await openScreen(page, context, dialog ? dialogScreen(dialog) : 'binder');
        await textScale(page, 1);
        if (panel) {
          await page.locator(panel.trigger).press('Enter');
          await page.locator(scope).waitFor();
        }
        if (dialog) {
          const modal = await openDialog(page, dialog);
          await modal.evaluate((el) => el.setAttribute('data-sweep-dialog', ''));
          if (dialog === 'Card modal')
            await modal
              .locator('.modal-card-img')
              .evaluate((img: HTMLImageElement) => img.decode());
        }
        if (id === 'binder') await expect(page.locator('.insights-btn')).toBeVisible();
        if (process.env['SWEEP_PLANT']) await plant(page, scope, process.env['SWEEP_PLANT']);
        await page.mouse.move(-1, -1);
        await settle(page);
      };
      await open();
      const { cut, overlap } = await findTextLayout(page, scope, rails);
      const found = [
        ...findings('small', await findSmallText(page, scope)),
        ...findings(
          'faint',
          await findContrast(page, scope, { pictures, skip: ['.empty-icon', '.no-cover-icon'] }),
        ),
        ...findings('cut', cut),
        ...findings('overlap', overlap),
        ...findings(
          'sideways',
          await findHorizontalScroll(page, dialog || panel ? scope : undefined, rails),
        ),
      ];
      // We measure settled states. Run transitions faster without changing the
      // motion preference, skipping events or bypassing the kit's settle checks.
      const cdp = await context.newCDPSession(page);
      await cdp.send('Animation.enable');
      await cdp.send('Animation.setPlaybackRate', { playbackRate: 20 });
      const interactions = await findInteractions(page, scope, open, rails, {
        // Exercise the two navbar variants once each, including their menus.
        skipControls: id === 'home' || id === 'collection' ? undefined : 'app-navbar',
        bodyCuts: scope === 'body' ? cut : undefined,
      });
      for (const check of ['scrollbar', 'samestate', 'cut'] as const)
        found.push(...findings(check, interactions[check]));
      const report = process.env['SWEEP_REPORT'];
      if (report) {
        const dir = join(report, info.project.name);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, id + '.json'), JSON.stringify(found, null, 2) + '\n');
      }
      expect(errors(id, size, found, KNOWN), id + ' at ' + size).toEqual([]);
    });
  }
});
