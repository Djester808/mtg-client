import type { Page } from '@playwright/test';
import { capture, expect, fonts, settleLayout, test, tokenDump } from './kit';

// #1164. Each row names the template under src/app (without .component.html/ts)
// and the routes or modes which reach it. A file that no page of its own opens is an
// omit() row with the reason. The source gate reads these same calls.
function host(component: string, file: string, ...pages: string[]) {
  return { component, file, pages };
}
function omit(component: string, file: string, reason: string) {
  return { component, file, reason, pages: [] };
}

export const sharedParts = {
  // Move, added date and Owned details belong to a binder copy. Only the editors
  // have copy actions. Compare the four shared tabs and the common window chrome.
  'card window': [
    host('app-card-modal', 'collection/collection-detail/collection-card-modal', 'collection'),
    host('app-card-modal', 'deck/deck-detail/deck-detail', 'deck'),
    host(
      'app-card-modal',
      'components/card-search-panel/card-search-panel',
      'build',
      'add',
      'binder add',
      'binder build',
    ),
    host(
      'app-card-modal',
      'components/deck-suggestions-panel/deck-suggestions-panel',
      'suggestions',
    ),
    host('app-card-modal', 'deck/ai-deck-builder/ai-deck-builder', 'builder'),
    host('app-card-modal', 'commanders/commander-detail/commander-detail', 'commander'),
    host('app-card-modal', 'explore/explore', 'explore'),
    host('app-card-modal', 'forum/forum-detail/forum-detail', 'forum'),
    host('app-card-modal', 'home/home', 'home'),
    omit(
      'app-collection-card-modal',
      'collection/collection-detail/collection-detail',
      "Wraps the window opened as 'collection'",
    ),
    omit(
      'app-deck-suggestions-panel',
      'deck/deck-detail/deck-detail',
      "Wraps the window opened as 'suggestions'",
    ),
    omit('app-deck-build', 'deck/deck-detail/deck-detail', "Wraps the window opened as 'build'"),
  ],
  // The binder alone has a language picker. Build projects a workspace in place of the drawer.
  'side panel': [
    host('app-card-search-panel', 'collection/collection-detail/collection-detail', 'binder'),
    host('app-card-search-panel', 'deck/deck-detail/deck-detail', 'deck'),
    omit(
      'app-card-search-panel',
      'deck/deck-build/deck-build',
      'Full workspace without the Add cards header or close button',
    ),
    omit(
      '.side-panel',
      'forum/forum-detail/forum-detail',
      'Static post information, no drawer controls or tabs',
    ),
  ],
  // Compare selected and unselected styles by state. Notes and Tags replace the tabs with a title.
  'side panel tabs': [
    host('.side-panel', 'deck/deck-detail/deck-detail', 'rules', 'commander', 'stats'),
    omit('.panel-tabs', 'deck/deck-detail/deck-detail', 'The tab row inside the drawer above'),
    omit(
      'app-deck-insights-tabs',
      'deck/deck-detail/deck-detail',
      'Stats/Mana switch inside Insights only',
    ),
  ],
  // Free columns alone have rename, drag and remove. Price totals belong to private decks.
  'column and group headings': [
    host(
      '.col-group-header',
      'collection/collection-detail/collection-detail',
      'binder',
      'binder list',
    ),
    host('.group-header', 'deck/deck-detail/deck-detail', 'deck', 'deck list', 'stacks', 'free'),
    omit('.free-col-header', 'deck/deck-detail/deck-detail', "Opened as 'free' above"),
    host('.group-header', 'forum/forum-detail/forum-detail', 'forum'),
  ],
  // A binder has location, language and condition. Decks have a rule switch.
  'filter panel': [
    host('app-card-grid-filters', 'collection/collection-detail/collection-detail', 'binder'),
    host('app-card-grid-filters', 'deck/deck-detail/deck-detail', 'deck'),
    omit(
      'app-collection-filters',
      'components/card-grid-filters/card-grid-filters',
      'Wraps the dialog both pages above open',
    ),
    omit(
      'app-collection-filters',
      'explore/explore',
      'Brings its own fields to the dialog (MtgEngine#1195); explore-filter-sheet.spec.ts',
    ),
    omit(
      'app-collection-filters',
      'explore/commander-directory/commander-directory',
      'Brings its own fields to the dialog (MtgEngine#1195); explore-filter-sheet.spec.ts',
    ),
    omit(
      'app-card-grid-filters',
      'forum/forum-detail/forum-detail',
      'Uses the inline facets below, not the Filters dialog',
    ),
  ],
  // The catalogue sheet is shared by Build and the Commander search. Both offer
  // Creature. The remaining types and colour identity rules depend on eligibility.
  'search filter panel': [
    host('app-build-search-tools', 'deck/deck-build/deck-build', 'build'),
    host(
      'app-build-search-tools',
      'components/card-search-panel/card-search-panel',
      'commander search',
    ),
  ],
  'filter facets': [
    host('app-filter-facets', 'home/home', 'home'),
    host('app-filter-facets', 'components/card-search-panel/card-search-panel', 'binder', 'deck'),
    host('app-filter-facets', 'components/card-grid-filters/card-grid-filters', 'forum'),
  ],
  // Stacks and Free arrange are deck layouts. Merge printings is a binder setting. Only decks show prices.
  'view menu': [
    host('app-collection-view', 'collection/collection-detail/collection-detail', 'binder'),
    host('app-collection-view', 'deck/deck-detail/deck-detail', 'deck'),
    omit(
      'app-view-menu',
      'components/insight-cards/insight-cards',
      'Chart display picker only, not card layout',
    ),
  ],
  // Compare a held regular copy. Tile strips collapse into menus and have no finish row.
  'count stepper': [
    host('app-finish-counter', 'collection/collection-detail/collection-card-modal', 'collection'),
    host('app-finish-counter', 'components/card-actions/card-actions', 'deck', 'add', 'build'),
    host(
      'app-finish-counter',
      'components/card-search-panel/card-search-panel',
      'binder add',
      'binder build',
    ),
    omit(
      'app-finish-counter',
      'collection/collection-detail/collection-detail',
      'Compact tile strip rather than a window row',
    ),
    omit(
      'app-card-actions',
      'collection/collection-detail/collection-card-modal',
      "Wraps the stepper opened as 'collection'",
    ),
    omit('app-card-actions', 'deck/deck-detail/deck-detail', "Wraps the stepper opened as 'deck'"),
    omit(
      'app-card-actions',
      'components/card-search-panel/card-search-panel',
      "Wraps the stepper opened as 'add' and 'binder add'",
    ),
    omit(
      'app-card-actions',
      'components/deck-suggestions-panel/deck-suggestions-panel',
      'Suggestions only adds or removes a card, never passes a row to step',
    ),
  ],
  // No-results only offers to clear a filter. Compare first-use actions. Only Decks also links to the AI builder.
  'empty state': [
    host('.empty-state', 'collection/collection-list/collection-list', 'collections'),
    host('.empty-state', 'deck/deck-list/deck-list', 'decks'),
    host('.empty-state', 'collection/collection-detail/collection-detail', 'binder'),
    host('.empty-state', 'deck/deck-detail/deck-detail', 'deck'),
    omit(
      '.empty-state',
      'explore/explore',
      'Plain no-results sentence without icon, heading or action',
    ),
  ],
  // Rules reserves space for retry on short landscape with 12px vertical padding.
  // Only the page's primary failure is compared. Per-section retries below depend
  // on their own tab, drawer or partial results, not a failed page load.
  'load error': [
    host('app-load-error', 'collection/collection-list/collection-list', 'collections'),
    host('app-load-error', 'deck/deck-list/deck-list', 'decks'),
    host('app-load-error', 'collection/collection-detail/collection-detail', 'binder'),
    host('app-load-error', 'deck/deck-detail/deck-detail', 'deck'),
    host('app-load-error', 'community/players-list/players-list', 'players'),
    host('app-load-error', 'community/user-profile/user-profile', 'profile'),
    host('app-load-error', 'profile/profile-edit/profile-edit', 'account'),
    host('app-load-error', 'forum/forum-list/forum-list', 'posts'),
    host('app-load-error', 'forum/forum-detail/forum-detail', 'forum'),
    host('app-load-error', 'kb/kb', 'rules'),
    omit(
      'app-load-error',
      'explore/commander-directory/commander-directory',
      'Disclosure within Explore',
    ),
    omit('app-load-error', 'account/account-safety', 'Inline blocked-player list'),
    omit(
      'app-load-error',
      'commanders/commander-charts/commander-charts',
      'Individual chart retry',
    ),
    host('app-load-error', 'commanders/commander-detail/commander-detail', 'commander'),
    omit(
      'app-load-error',
      'components/account-identity/account-identity',
      'Account identity section',
    ),
    omit('app-load-error', 'components/card-community/card-community', 'Community tab'),
    omit('app-load-error', 'components/set-picker/set-picker', 'Failed set list, inside its menu'),
    omit('app-load-error', 'components/card-history-panel/card-history-panel', 'History tab'),
    omit('app-load-error', 'components/card-modal/card-modal', 'Card window subrequest'),
    omit('app-load-error', 'components/card-prices-panel/card-prices-panel', 'Prices tab'),
    omit('app-load-error', 'components/card-scanner/card-scanner', 'Scanner results'),
    omit(
      'app-load-error',
      'components/card-search-panel/card-search-panel',
      'Search results inside drawer',
    ),
    omit(
      'app-load-error',
      'components/collection-metadata/collection-metadata',
      'Owned details tab',
    ),
    omit(
      'app-load-error',
      'components/collection-value-chart/collection-value-chart',
      'Individual chart retry',
    ),
    omit('app-load-error', 'components/cover-picker-modal/cover-picker-modal', 'Cover dialog'),
    omit(
      'app-load-error',
      'components/deck-suggestions-panel/deck-suggestions-panel',
      'Suggestion drawer',
    ),
    omit(
      'app-load-error',
      'components/email-verification/email-verification',
      'Verification prompt',
    ),
    omit('app-load-error', 'components/keyword-sheet/keyword-sheet', 'Keyword sheet'),
    omit('app-load-error', 'components/location-manager/location-manager', 'Locations dialog'),
    omit('app-load-error', 'components/mana-suggest-panel/mana-suggest-panel', 'Mana drawer'),
    omit('app-load-error', 'deck/deck-build/deck-build', 'Workspace search and deck panes'),
    omit('app-load-error', 'deck/deck-status/deck-status-panel', 'Rules drawer'),
    omit('app-load-error', 'deck/secondary-commander/secondary-commander', 'Partner picker'),
    omit('app-load-error', 'explore/explore', 'Individual recommendation sections'),
    omit('app-load-error', 'home/home', 'Search, sets and previews fail independently'),
    omit(
      'app-load-error',
      'tools/life-counter/background-picker/background-picker',
      'Background picker sheet',
    ),
  ],
  // Inline retries have no warning icon and use the compact title.
  'inline load error': [
    host('app-load-error', 'commanders/commander-list/commander-list', 'commanders'),
    host('app-load-error', 'community/public-collection/public-collection', 'sharing', 'public'),
    host('app-load-error', 'account/account-security', 'security'),
  ],
  // Explore and Add cards also offer a persistent last-add button without a bar.
  // On desktop the shell handles both Add and Build. Only phones mount local bars.
  'Undo bar': [
    host('app-collection-undo', 'app', 'add', 'build'),
    host('app-collection-undo', 'components/card-search-panel/card-search-panel', 'preview'),
    host('app-collection-undo', 'deck/deck-build/deck-build', 'workspace'),
    host('app-collection-undo', 'components/card-search-panel/build-search-tools', 'sheet'),
    omit('app-collection-undo', 'explore/explore', 'Last addition button only'),
  ],
  // Destructive actions only. Save and the three-choice exit have different actions.
  // Subject and note are optional. Compare the body frame and size the Cancel
  // offset from the button group, whose width follows the destructive verb.
  'confirm window': [
    host('app-confirm-dialog', 'collection/collection-list/collection-list', 'collections'),
    host('app-confirm-dialog', 'deck/deck-list/deck-list', 'decks'),
    host('app-confirm-dialog', 'deck/deck-detail/deck-detail', 'column'),
    host('app-confirm-dialog', 'components/collection-bulk-tools/collection-bulk-tools', 'bulk'),
    host('app-confirm-dialog', 'components/location-manager/location-manager', 'location'),
    host('app-confirm-dialog', 'forum/forum-detail/forum-detail', 'post'),
    host('app-confirm-dialog', 'components/content-menu/content-menu', 'block', 'profile'),
    omit(
      'app-content-menu',
      'community/user-profile/user-profile',
      "Wraps the window opened as 'profile'",
    ),
    omit(
      'app-content-menu',
      'forum/forum-detail/forum-detail',
      "Wraps the window opened as 'block'",
    ),
    omit(
      'app-location-manager',
      'components/location-select/location-select',
      "Wraps the window opened as 'location'",
    ),
    omit(
      'app-collection-bulk-tools',
      'collection/collection-detail/collection-detail',
      "Wraps the window opened as 'bulk'",
    ),
  ],
};

export type Part = keyof typeof sharedParts;
export const pagesFor = (part: Part) => sharedParts[part].flatMap((row) => row.pages);

// Differences that are meant: the page and the properties, with the reason. A property with a
// value must still be exactly that value on that page. null: it follows the content or width.
type Intended = {
  part: Part;
  hosts: string[];
  values: Record<string, string | null>;
  reason: string;
};
const intended: Intended[] = [
  {
    part: 'load error',
    hosts: ['rules'],
    values: { 'frame padding': '12px 24px 12px 24px' },
    reason:
      'The Rules page cannot scroll. It reserves the retry space in short landscape ' +
      'with a 12px block inset (kb.component.scss)',
  },
  {
    part: 'filter facets',
    hosts: ['binder', 'deck', 'forum'],
    values: {
      'Creature horizontal offset from left': null,
      'Land horizontal offset from left': null,
      'Land vertical offset from top': null,
    },
    reason:
      'Chips are centred rows that wrap to the width they get, and a forum post lists ' +
      'only the types in its deck',
  },
  {
    part: 'Undo bar',
    hosts: ['preview'],
    values: {
      'frame corner radius': '0px',
      'frame padding': '8px 16px 8px 16px',
      'message horizontal offset from left': null,
      'message vertical offset from center': null,
      'Undo horizontal offset from right': null,
      'Undo vertical offset from center': null,
    },
    reason:
      'Docked at the foot of the card window, edge to edge, so it covers none of it. ' +
      'The offsets move with the missing floating border',
  },
];

type Point = [
  selector: string,
  x?: 'left' | 'right' | 'center',
  y?: 'top' | 'bottom' | 'center',
  frame?: string,
];
export type Sample = { root: string; points: Record<string, Point> };
type Reading = Record<string, string | number>;

async function measure(page: Page, { root, points }: Sample, where: string) {
  const panel = page.locator(root).first();
  await expect(panel, where).toBeVisible();
  await page.mouse.move(0, 0);
  await settleLayout(page);
  const result: Reading = {};
  const positions: { name: string; x: number; y: number }[] = [];
  const record = async (name: string, target: typeof panel) => {
    await expect(target, where + ' ' + name).toBeVisible();
    const [style] = await tokenDump(target);
    const { box } = style;
    // Tab location follows the name, but the accent follows selection.
    const { ink, control } = await target.evaluate((el) => ({
      ink: el.matches('.panel-tabs button') ? el.getAttribute('aria-selected') : null,
      control: el.matches('button,input,[role=tab],select,textarea'),
    }));
    const colour = ink === null ? name : ink === 'true' ? 'selected tab' : 'unselected tab';
    if (ink === 'false' && result[colour + ' text colour'])
      expect(style.color, where + ' ' + name + ' resting colour').toBe(
        result[colour + ' text colour'],
      );
    expect(box.width, where + ' ' + name).toBeGreaterThan(0);
    Object.assign(result, {
      [name + ' corner radius']: style.borderRadius,
      [name + ' typeface']: style.fontFamily,
      [name + ' font size']: style.fontSize,
      [name + ' line height']: style.lineHeight,
      [name + ' font weight']: style.fontWeight,
      [name + ' letter spacing']: style.letterSpacing,
      [name + ' text case']: style.textTransform,
      [colour + ' text colour']: style.color,
      [name + ' background colour']: style.background,
      [name + ' padding']: style.padding,
    });
    if (control) result[name + ' height'] = box.height;
    return box;
  };
  const outer = await record('frame', panel);
  expect(Object.keys(points).length, where).toBeGreaterThan(1);
  for (const [name, [selector, x = 'left', y = 'top', frame]] of Object.entries(points)) {
    const target = panel.locator(selector).first();
    const box = await record(name, target);
    const parent = frame
      ? await target.evaluate((el, selector) => {
          const { x, y, width, height } = el.closest(selector)!.getBoundingClientRect();
          return { x, y, width, height };
        }, frame)
      : outer;
    const dx = box.x - parent.x,
      dy = box.y - parent.y;
    const centre = dx + (box.width - parent.width) / 2;
    const empty = root === '.empty-state';
    // Blink places edges on 1/64 px steps, so a centred part can sit half a step off either
    // way and hosts differ by that alone. Assert each centre against the panel instead: an
    // equal shift on every empty page cannot pass, and then there is nothing left to compare.
    if (empty) expect(Math.abs(centre), where + ' ' + name).toBeLessThanOrEqual(1 / 128);
    result[name + ' horizontal offset from ' + x] =
      x === 'left' ? dx : x === 'right' ? parent.width - box.width - dx : empty ? 0 : centre;
    result[name + ' vertical offset from ' + y] =
      y === 'top'
        ? dy
        : y === 'bottom'
          ? parent.height - box.height - dy
          : dy + (box.height - parent.height) / 2;
    positions.push({ name, x: box.x, y: box.y + box.height / 2 });
  }
  result['reading order'] = positions
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((p) => p.name)
    .join(' → ');
  await capture(page, where);
  return result;
}

export function sharedTest(part: Part, show: (page: Page, host: string) => Promise<Sample>) {
  test('shared ' + part, async ({ context }, info) => {
    test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
    test.fixme(
      part === 'column and group headings',
      "MtgEngine#1184: binder and forum headings differ from the deck's, which should win.",
    );
    test.fixme(
      part === 'view menu',
      'MtgEngine#1183: the binder Build button is 6px taller than the deck one, corners differ.',
    );
    // MtgEngine#1185: the Build workspace and its filter sheet give the Undo bar smaller
    // text, so those two pages wait. A phone compares the floating bar with the docked one.
    const undoPages = info.project.use.hasTouch ? ['add', 'preview'] : ['add', 'build'];
    const hosts = pagesFor(part).filter((host) => part !== 'Undo bar' || undoPages.includes(host));
    expect(hosts.length).toBeGreaterThan(1);
    // One page load per host. The card window's twelve took 3.8 minutes on a loaded machine.
    test.setTimeout(Math.max(150000, hosts.length * 30000));
    let reference: Reading | undefined;
    const differences: string[] = [];
    for (const host of hosts) {
      await test.step(host, async () => {
        const page = await context.newPage();

        await fonts(page, 'dejavu');
        const sample = await show(page, host);
        const actual = await measure(page, sample, part + ' ' + host);
        reference ??= actual;
        const meant = intended.find((i) => i.part === part && i.hosts.includes(host));
        for (const key of new Set([...Object.keys(reference), ...Object.keys(actual)])) {
          const value = reference[key];
          if (meant && key in meant.values) {
            const own = meant.values[key];
            if (own !== null) expect(actual[key], part + ' on ' + host + ', ' + key).toBe(own);
          } else if (actual[key] !== value)
            differences.push(
              part +
                ' on ' +
                host +
                ', ' +
                key +
                ' was ' +
                actual[key] +
                ', ' +
                hosts[0] +
                ' had ' +
                value,
            );
        }
        await page.evaluate(() => localStorage.clear());
        await page.close();
      });
    }
    expect(differences, differences.join('\n')).toEqual([]);
  });
}
