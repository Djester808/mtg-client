import {
  BINDER,
  NONE,
  ROW,
  serve,
  servePrintings,
  signetCard,
  signetRow,
} from './support/arcane-signet';
import { FIXTURE_USER } from './support/session';
import { FORUM_POST, forumPost } from './support/forum-post';
import { openFirstCard } from './support/open-card-modal';
import { type Locator, type Page } from '@playwright/test';
import collection from './fixtures/collection-detail.json';
import deck from './fixtures/deck-detail.json';
import { ROUTES } from './routes';
import {
  capture,
  expect,
  fonts,
  noHorizontalScroll,
  openDialog,
  openRoute,
  openScreen,
  readInk,
  resize,
  routeFixtures,
  settle,
  settleLayout,
  sweepFixtures,
  test,
  textScale,
  tokenDump,
} from './support/kit';

// #776. Measure the painted control, including when the visible badge is smaller
// than the hit target. Neither the accessible state nor an icon change alone passes.
async function measure(button: Locator) {
  await settle(button.page());
  return button.evaluate((b) => {
    const face = b.matches('.tile-select')
      ? b.querySelector('i')!
      : (b.querySelector('.fx-toggle-pill, .chip-dfc-glyph') ?? b);
    const disc = b.closest('app-collection-filters :is([data-chips="colors"], [data-chips="cmc"])');
    const s = getComputedStyle(face);
    const caret = b.querySelector('.cp-check-caret, .set-trigger-arrow');
    const bar = b.closest('.fc-bar');
    const label = b.querySelector('.ctl-toggle-label > span');
    const glyph = label?.querySelector('i');
    const icon = glyph?.getBoundingClientRect();
    let group = null;
    if (label && glyph && icon?.width) {
      // Ignore template whitespace and measure the line next to the icon.
      const text = document.createTreeWalker(label, NodeFilter.SHOW_TEXT).nextNode()!;
      const value = text.textContent!;
      const range = document.createRange();
      range.setStart(text, value.length - value.trimStart().length);
      range.setEnd(text, value.trimEnd().length);
      const lines = range.getClientRects();
      const trailing = text.compareDocumentPosition(glyph) & Node.DOCUMENT_POSITION_FOLLOWING;
      const word = trailing ? lines[lines.length - 1] : lines[0];
      const box = b.getBoundingClientRect();
      const style = getComputedStyle(b);
      const contentLeft =
        box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
      const left = trailing ? word.left : icon.left;
      const right = trailing ? icon.right : word.right;
      group = {
        gap: trailing ? icon.left - word.right : word.left - icon.right,
        firstLeft: lines[0].left,
        contentLeft,
        offCentre: (left + right - box.left - box.right) / 2,
      };
    }
    const {
      offsetLeft: x,
      offsetTop: y,
      offsetWidth: width,
      offsetHeight: height,
    } = b as HTMLElement;
    const scrollers = [];
    for (let p = b.parentElement; p; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (/auto|scroll/.test(style.overflow)) {
        scrollers.push([
          p.tagName,
          p.clientWidth,
          p.scrollWidth,
          p.offsetWidth - p.clientWidth,
          p.offsetHeight - p.clientHeight,
        ]);
      }
    }
    // The transparent hit area extends scrollHeight beyond the visible pill.
    // Measure content alone, keeping the active dot and the original layout.
    const hitArea = getComputedStyle(b).getPropertyValue('--pill-space')
      ? b.animate({ inset: ['0px', '0px'] }, { pseudoElement: '::before', fill: 'both' })
      : null;
    const clipped = b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1;
    hitArea?.cancel();
    return {
      fill: s.backgroundColor + ' ' + s.backgroundImage,
      edge: s.borderTopColor,
      ink: s.color,
      shadow: s.boxShadow,
      radius: s.borderRadius,
      flip: b.matches('.ct-flip, .modal-flip-btn, .card-flip-btn, .result-flip-btn'),
      chosenSet: !!b.querySelector('.set-trigger-code'),
      rarity: b.matches('.rarity-badge') && !b.closest('.binder-panel'),
      outer: !disc && b.matches('.color-chip'),
      disc: disc && {
        kind: disc.getAttribute('data-chips'),
        width: s.borderTopWidth,
        target: getComputedStyle(b).backgroundColor,
        image: getComputedStyle(b).backgroundImage,
        shadow: getComputedStyle(b).boxShadow,
      },
      bar:
        bar &&
        [bar, ...Array.from(bar.querySelectorAll(':scope > button'))].map((part) => {
          const rect = part.getBoundingClientRect();
          return [rect.width, rect.height];
        }),
      box: [x, y, width, height],
      group,
      scrollers,
      clipped,
      hovered: b.matches(':hover'),
      caret: caret
        ? new DOMMatrix(getComputedStyle(caret).transform).a < 0
          ? 'up'
          : 'down'
        : null,
    };
  });
}

// Native dialogs and menu backdrops intercept the mouse. Ask Chromium to keep
// :hover on the real trigger in that case, without removing or restyling the overlay.
async function hoverOpen(page: Page, button: Locator) {
  await button.hover({ force: true });
  if (await button.evaluate((b) => b.matches(':hover'))) return;
  const session = await page.context().newCDPSession(page);
  await session.send('DOM.enable');
  await session.send('CSS.enable');
  const { root } = await session.send('DOM.getDocument');
  const { nodeId } = await session.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: '[data-open-probe]',
  });
  await session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
  return session;
}

// Use the kit's contrast calculation for both the label and a sample of
// the visible edge against the surface around the button.
async function contrast(page: Page, look: Look) {
  await page.evaluate(
    ({ color, flip }) => {
      const b = document.querySelector('[data-open-probe]')!;
      const sample = document.createElement('span');
      sample.id = 'edge-sample';
      sample.textContent = 'I';
      sample.style.cssText =
        'position:fixed;left:0;top:0;font-size:12px;pointer-events:none;color:' + color;
      // Flip sits over art. Measure against the actual opaque button, including its tint.
      if (flip) {
        const s = getComputedStyle(b);
        sample.style.backgroundColor = s.backgroundColor;
        sample.style.backgroundImage = s.backgroundImage;
      }
      b.parentElement!.append(sample);
    },
    { color: look.edge, flip: look.flip },
  );
  const pictures = look.bar ? [{ host: '.card-tile', layer: '.ct-art', grey: 255 }] : [];
  const border = await readInk(page, '#edge-sample', { pictures });
  const mana = look.disc?.kind === 'cmc';
  const label = await readInk(page, '[data-open-probe]', { pictures });
  await page.locator('#edge-sample').evaluate((e) => e.remove());
  expect.soft([...border.unread, ...label.unread]).toEqual([]);
  expect.soft(border.inks[0]?.ratio).toBeGreaterThanOrEqual(3);
  if (look.chosenSet) {
    for (const part of ['set-trigger-code', 'set-trigger-name'])
      expect
        .soft(
          label.inks.some((ink) => ink.what.includes(part)),
          part,
        )
        .toBe(true);
  }
  if (look.rarity || look.flip) expect.soft(label.inks.length).toBeGreaterThan(0);
  if (mana) expect.soft(label.inks).toHaveLength(1);
  if (look.bar) {
    const measured = label.inks.map((ink) => ink.what).join(' ');
    for (const part of ['fc-num', 'fc-glyph', 'fc-caret']) expect.soft(measured).toContain(part);
  }
  for (const ink of label.inks)
    expect
      .soft(ink.ratio, ink.what)
      .toBeGreaterThanOrEqual(!look.bar && ink.what.startsWith('icon') ? 3 : 4.5);
}

type Look = Awaited<ReturnType<typeof measure>>;

function checkLayout(
  name: string,
  docks: boolean,
  states: { closed: Look; open: Look; hover?: Look; openHover?: Look },
) {
  const { closed, open, hover, openHover } = states;
  expect.soft(closed.hovered).toBe(false);
  expect.soft(open.hovered).toBe(false);
  for (const [state, look] of Object.entries(states)) {
    if (closed.bar) expect.soft(look.bar, name + ' ' + state).toEqual(closed.bar);
    expect.soft(look.clipped, name + ' ' + state).toBe(false);
    // The compact binder header hides action icons together.
    if (name === 'Add' && !hover && !closed.group) {
      expect.soft(look.group, state).toBeNull();
    } else if (['Add', 'AddCards', 'name'].includes(name)) {
      expect.soft(Math.round(look.group!.gap), state).toBe(name === 'name' ? 4 : 6);
      if (name === 'name') {
        expect.soft(look.group!.firstLeft, state).toBe(look.group!.contentLeft);
      } else {
        expect.soft(Math.abs(look.group!.offCentre), state).toBeLessThan(1);
      }
    }
  }
  if (hover && openHover) {
    expect.soft(hover.hovered).toBe(true);
    for (const [before, after] of [
      [closed, hover],
      [open, openHover],
    ]) {
      expect.soft(after.box, name + ' on hover').toEqual(before.box);
      expect.soft(after.scrollers, name + ' on hover').toEqual(before.scrollers);
    }
    expect.soft(openHover.edge).toBe(open.edge);
    if (open.disc || (name === 'Rarity' && !open.rarity) || name === 'Type') {
      expect.soft(openHover.hovered).toBe(true);
      expect.soft(openHover.fill).toBe(open.fill);
      expect.soft(openHover.ink).toBe(open.ink);
    } else expect.soft(openHover.fill).not.toBe(open.fill);
  }
  checkPlacement(name, docks, open, closed);
}

function checkPlacement(name: string, docks: boolean, open: Look, closed: Look) {
  // Build replaces the workspace. Docking a deck tool narrows the workspace
  // and repositions its buttons, but must never resize the trigger. The long
  // name's toggle follows text that expands or collapses before it.
  if (name !== 'Build') {
    if (!docks && !open.disc) expect.soft(open.scrollers, name).toEqual(closed.scrollers);
    if (name === 'charts') {
      // Extra charts are inserted above their full-width disclosure.
      expect
        .soft([open.box[0], ...open.box.slice(2)])
        .toEqual([closed.box[0], ...closed.box.slice(2)]);
    } else if (open.disc || docks || name === 'name' || name.endsWith('-empty'))
      expect.soft(open.box.slice(2), name).toEqual(closed.box.slice(2));
    else expect.soft(open.box, name).toEqual(closed.box);
  }
}

async function check(button: Locator, name: string, docks = false) {
  const page = button.page();
  // Include the screen even on case-insensitive filesystems (Grid/grid, Mana, Build).
  const file = test.info().title;
  const attr = await button.evaluate((b) =>
    b.hasAttribute('aria-pressed') ? 'aria-pressed' : 'aria-expanded',
  );
  if (name === 'Keep') {
    await expect(button).toHaveAttribute(attr, 'true');
    await button.click();
  }
  await expect(button).toHaveAttribute(attr, 'false');
  await button.scrollIntoViewIfNeeded();
  await page.mouse.move(1, 1);
  const closed = await measure(button);
  await capture(page, file + '-closed');
  const mouse = !test.info().project.use.hasTouch;
  const forced = test.info().project.use.forcedColors === 'active';
  if (mouse) await button.hover();
  const hover = mouse ? await measure(button) : closed;
  if (mouse) await capture(page, file + '-hover');
  await button.click();
  await expect(button).toHaveAttribute(attr, 'true');
  await page.mouse.move(1, 1);
  await button.evaluate((b) => b.setAttribute('data-open-probe', ''));
  const open = await measure(button);
  const tokens = await button.evaluate((b) => {
    const probe = b.appendChild(document.createElement('span'));
    probe.style.cssText =
      'position:absolute;pointer-events:none;border-radius:var(--ctl-radius);color:var(--accent);background-color:var(--bg-void);border-color:var(--accent-hover);background-image:linear-gradient(var(--accent-12), var(--accent-12))';
    const s = getComputedStyle(probe);
    const values = {
      radius: s.borderRadius,
      accent: s.color,
      dark: s.backgroundColor,
      hover: s.borderTopColor,
      wash: s.backgroundImage,
    };
    probe.remove();
    return values;
  });
  if (['Keep', 'binders', 'decks'].includes(name)) expect.soft(open.radius).toBe(tokens.radius);
  if (name === 'grid') {
    expect.soft(open.fill).toBe(tokens.accent + ' none');
    await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  }
  if (!forced) await contrast(page, open);
  await capture(page, file + '-open');
  const session = mouse ? await hoverOpen(page, button) : undefined;
  const openHover = mouse ? await measure(button) : open;
  if (mouse) await capture(page, file + '-open-hover');
  if (mouse) await contrast(page, openHover);
  const states = mouse ? { closed, hover, open, openHover } : { closed, open };
  await test
    .info()
    .attach(file, { contentType: 'application/json', body: JSON.stringify(states, null, 2) });
  checkLayout(name, docks, states);
  checkPaint(name, { closed, hover, open, openHover }, tokens, mouse, forced);
  await session?.detach();
  await button.evaluate((b) => b.removeAttribute('data-open-probe'));
  await noHorizontalScroll(page, name);
  return open;
}

function checkPaint(
  name: string,
  { closed, hover, open, openHover }: { closed: Look; hover: Look; open: Look; openHover: Look },
  tokens: { accent: string; dark: string; hover: string; wash: string },
  mouse: boolean,
  forced: boolean,
) {
  for (const active of mouse ? [open, openHover] : [open]) {
    if (active.rarity) {
      expect
        .soft(active.fill)
        .toBe(active === open ? closed.fill : closed.fill.replace('none', tokens.wash));
      expect.soft(active.ink).toBe(closed.ink);
      expect.soft(active.edge).toBe(tokens.accent);
      expect
        .soft(active.shadow)
        .toBe(tokens.accent + ' 0px 0px 0px 2px inset, ' + tokens.dark + ' 0px 0px 0px 3px inset');
      for (const off of [closed, hover]) {
        expect.soft(active.edge).not.toBe(off.edge);
        expect.soft(active.shadow).not.toBe(off.shadow);
      }
      continue;
    }
    if (active.flip)
      expect.soft(active.fill.startsWith(tokens.dark + ' linear-gradient(')).toBe(true);
    if (name === 'grid' && active === openHover && mouse)
      expect.soft(active.fill).toBe(tokens.hover + ' none');
    expect.soft(active.fill, name + ' vs closed').not.toBe(closed.fill);
    if (mouse) expect.soft(active.fill, name + ' vs hovered').not.toBe(hover.fill);
    if (active.disc) {
      expect.soft(active.disc.width).toBe('1px');
      expect.soft(active.disc.image).toBe('none');
      if (!forced) expect.soft(active.disc.shadow).toContain('inset');
    } else if (active.outer) {
      expect.soft(active.edge).toBe(tokens.accent);
      expect.soft(active.shadow).toBe(tokens.accent + ' 0px 0px 0px 1px');
    } else if (!forced) {
      expect.soft(active.shadow, name + ' stronger edge').toContain('inset');
      expect.soft(active.shadow, name + ' edge colour').toContain(active.edge);
      expect.soft(active.shadow).not.toBe(closed.shadow);
    }
    if (name === 'set-list') {
      expect.soft(active.caret).toBe('up');
      expect.soft(closed.caret).toBe('down');
    }
    if (['Singleton', 'Identity', 'Legality'].includes(name)) {
      expect.soft(active.ink).toBe(closed.ink);
      expect.soft(active.edge).toBe(closed.ink);
      expect.soft(active.caret).toBe('up');
      expect.soft(closed.caret).toBe('down');
    }
  }
}

test.beforeEach(async ({ page }) => {
  await page.route('**/value-history*', (r) => r.fulfill({ json: [] }));
});

// Every entry gets its own page, so menus, focus and persisted toggles start clean.
const binder = {
  Filters: '.filters-trigger',
  View: '.view-trigger',
  Insights: '.insights-btn',
  Export: '.export-btn',
  Add: '.header-actions .add-btn',
  Select: '.collection-select',
};
for (const [name, selector] of Object.entries(binder)) {
  test(
    'binder ' + name + ' stays visibly active with and without hover',
    async ({ page, context }, info) => {
      test.skip(
        !['se-375', 'fold-344', 'desktop-1280', 'desktop-1920', 'forced-colors'].includes(
          info.project.name,
        ),
      );
      await openScreen(page, context, 'binder');
      if (info.project.name === 'desktop-1920') await textScale(page, 2);
      if (info.project.name === 'fold-344') {
        await resize(page, { width: 320, height: 667 });
        await textScale(page, 2);
      }
      await check(page.locator(selector), name);
    },
  );
}

// The eye is a toggle too, but a bare icon: its state is the icon, "Value hidden" and
// aria-pressed, never the pressed buttons' fill and ring (MtgEngine#1022).
test('binder value eye stays bare when pressed', async ({ page, context }, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name));
  await openScreen(page, context, 'binder');
  const eye = page.locator('.value-toggle');
  const look = () =>
    eye.evaluate((b) => {
      (b as HTMLElement).blur();
      const s = getComputedStyle(b);
      return {
        fill: s.backgroundColor,
        border: s.borderTopWidth,
        ring: s.boxShadow,
        outline: s.outlineStyle,
        icon: b.querySelector('i')!.className,
      };
    });
  const bare = { fill: 'rgba(0, 0, 0, 0)', border: '0px', ring: 'none', outline: 'none' };
  await expect(eye).toHaveAttribute('aria-pressed', 'false');
  expect(await look()).toEqual({ ...bare, icon: 'bi bi-eye-slash' });
  await eye.click();
  await page.mouse.move(1, 1);
  await expect(eye).toHaveAttribute('aria-pressed', 'true');
  expect(await look()).toEqual({ ...bare, icon: 'bi bi-eye' });
  await expect(page.locator('.tools-meta')).toContainText('Value hidden');
});

test.describe('mouse including folded layouts', () => {
  test.beforeEach(async ({}, info) => test.skip(info.project.name !== 'desktop-1280'));
  const phone = (page: Page) => resize(page, { width: 375, height: 667 });
  for (const screen of ['binders', 'decks'] as const) {
    test(screen + ' tile options', async ({ page, context }) => {
      await openScreen(page, context, screen);
      await check(page.locator('.menu-btn').first(), screen);
    });
  }
  for (const [name, selector] of Object.entries({
    Account: '.account-btn',
    Navigation: '.nav-toggle',
  })) {
    test(name + ' menu', async ({ page, context }) => {
      await openScreen(page, context, 'binders');
      if (name === 'Navigation') await phone(page);
      await check(page.locator(selector).first(), name);
    });
  }
  for (const [id, prefix] of [
    ['forum', 'ff'],
    ['commanders', 'clf'],
  ]) {
    for (const kind of ['menu', 'color']) {
      test(id + ' ' + kind, async ({ page, context }) => {
        await openRoute(page, context, ROUTES.find((r) => r.id === id)!);
        await phone(page);
        if (kind === 'color') await page.locator('.' + prefix + '-menu-btn').click();
        await check(page.locator('.' + prefix + '-' + kind + '-btn').first(), id + '-' + kind);
      });
    }
  }
  for (const [name, selector] of Object.entries({
    Set: '.set-filter-menu .asm-btn',
    Type: '.text-chip',
    Color: '.color-chip',
    Mana: '[data-chips="cmc"] button',
  })) {
    test('binder filter ' + name, async ({ page, context }) => {
      await openScreen(page, context, 'binder');
      const dialog = await openDialog(page, 'Filters');
      const button = dialog.locator(selector).first();
      await check(button, name);
      if (name !== 'Color' && name !== 'Mana') return;

      // The selected button keeps the #898 fill even under the pointer.
      for (const forced of [false, true]) {
        if (forced) await page.emulateMedia({ forcedColors: 'active' });
        const expected = await page.evaluate((forced) => {
          const probe = document.body.appendChild(document.createElement('span'));
          probe.style.cssText = forced
            ? 'forced-color-adjust:none; color:HighlightText; background:Highlight; border-color:Highlight'
            : 'color:var(--on-accent); background:var(--accent-25); border-color:var(--accent)';
          const s = getComputedStyle(probe);
          const colors = { ink: s.color, raised: s.backgroundColor, accent: s.borderTopColor };
          probe.remove();
          return colors;
        }, forced);
        const selected = await measure(button);
        expect.soft(selected.edge).toBe(expected.accent);
        expect.soft(selected.fill).toBe(expected.raised + ' none');
        if (name === 'Mana') expect.soft(selected.ink).toBe(expected.ink);
        if (forced) {
          const off = await measure(dialog.locator(selector).nth(1));
          expect.soft(selected.fill).not.toBe(off.fill);
        }
      }
    });
  }
  for (const screen of ['home', 'binder']) {
    for (const i of [0, 1, 2])
      test(screen + ' search flag ' + i, async ({ page, context }) => {
        if (screen === 'home') await openRoute(page, context, ROUTES.find((r) => r.id === 'home')!);
        else await openScreen(page, context, 'binder');
        await check(
          page.locator(screen === 'home' ? '.search-flag-btn' : '.search-mode').nth(i),
          screen + '-flag-' + i,
        );
      });
  }
  for (const width of [375, 1280]) {
    test('forum format ' + width, async ({ page, context }) => {
      if (width === 375) await phone(page);
      await openRoute(page, context, ROUTES.find((r) => r.id === 'forum')!);
      if (width === 375) await page.locator('.ff-menu-btn').click();
      const group = page.getByRole('group', { name: 'Format', exact: true });
      await check(group.locator('.ff-chip').first(), 'format');
    });
  }

  for (const rarity of ['common', 'uncommon', 'rare', 'mythic']) {
    test('binder filter Rarity ' + rarity, async ({ page, context }) => {
      await openScreen(page, context, 'binder');
      const dialog = await openDialog(page, 'Filters');
      const chip = dialog.locator('.rarity-' + rarity);
      await check(chip, 'Rarity');
      await page.emulateMedia({ forcedColors: 'active' });
      const pair = await page.evaluate(() => {
        const probe = document.body.appendChild(document.createElement('span'));
        probe.style.cssText = 'forced-color-adjust:none;background:Highlight;color:HighlightText';
        const style = getComputedStyle(probe);
        const colors = { fill: style.backgroundColor + ' none', ink: style.color };
        probe.remove();
        return colors;
      });
      expect(await measure(chip)).toMatchObject({ ...pair, shadow: 'none' });
    });
  }

  for (const host of ['home', 'Add cards panel']) {
    for (const kind of ['Set', 'chosen Set', 'Color', 'Rarity']) {
      if (host !== 'home' && kind === 'Rarity') continue;
      test(host + ' ' + kind, async ({ page, context }) => {
        await phone(page);
        await page.route('**/api/cards/search*', (r) => r.fulfill({ json: [] }));
        if (host === 'home') await openRoute(page, context, ROUTES.find((r) => r.id === 'home')!);
        else {
          await openScreen(page, context, 'binder');
          await page.locator(binder.Add).click();
        }
        const scope = page.locator(host === 'home' ? 'app-home' : 'app-card-search-panel.is-open');
        await expect(scope).toBeVisible();
        const toggle = scope.locator('.fx-toggle');
        if (await toggle.isVisible()) await toggle.click();
        await settleLayout(page);
        if (kind === 'Color') {
          const chips = scope.locator('.color-chip');
          const first = chips.first();
          const second = chips.nth(1);
          const before = (await measure(second)).box;
          const open = await check(first, 'Color');
          await second.click();
          await page.mouse.move(1, 1);
          const next = await measure(second);
          const selected = await measure(first);
          await expect(first).toHaveAttribute('aria-pressed', 'true');
          await expect(second).toHaveAttribute('aria-pressed', 'true');
          expect(next.shadow).toBe(open.shadow);
          expect(selected.shadow).toBe(open.shadow);
          expect(selected.box).toEqual(open.box);
          expect(next.box).toEqual(before);
          const a = (await first.boundingBox())!;
          const b = (await second.boundingBox())!;
          expect(b.x - a.x - a.width).toBeGreaterThanOrEqual(2);
          return;
        }
        if (kind === 'Rarity') {
          await check(scope.locator('.rarity-common'), 'Rarity');
          return;
        }
        const trigger = scope.locator('.set-trigger');
        if (kind === 'chosen Set') {
          await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
          await trigger.click();
          await scope.locator('.set-option').first().click();
          await expect(trigger.locator('.set-trigger-code')).toHaveText('UND');
          await expect(trigger.locator('.set-trigger-name')).toHaveText('Unsanctioned');
        }
        await check(trigger, 'set-list');
        await expect(trigger).toBeFocused();
        await expect(scope.locator('.set-dropdown')).toBeVisible();
        await trigger.press('Space');
        await expect(trigger).toBeFocused();
        await expect(trigger).toHaveAttribute('aria-expanded', 'false');
        await expect(scope.locator('.set-dropdown')).toHaveCount(0);
      });
    }
  }

  test('Show all charts at 375', async ({ page, context }) => {
    await phone(page);
    const insights = ['Mana curve', 'Types', 'Sets', 'Rarity'].map((title, i) => ({
      title,
      points: [{ label: ['1', 'Creature', 'UND', 'Rare'][i], value: 1 }],
    }));
    await page.route('**/api/collections/*/query', (r) =>
      r.fulfill({ json: { ...collection, pageData: { ...collection.pageData, insights } } }),
    );
    await openScreen(page, context, 'binder');
    await page.locator(binder.Insights).click();
    const panel = page.getByRole('region', { name: 'Collection insights' });
    const more = panel.locator(':scope > button');
    await expect(more).toHaveText(/Show all charts/);
    await check(more, 'charts');
    await expect(more).toHaveText(/Show fewer charts/);
    await expect(panel.getByRole('heading', { name: 'Types' })).toBeVisible();
  });

  test('modal flip', async ({ page, context }) => {
    await routeFixtures(page);
    await openFirstCard(page, context, 'collection', (own) => [
      { ...own, imageUriNormalBack: deck.cards[0].cardDetails.imageUriNormal },
    ]);
    await check(page.locator('.modal-flip-btn'), 'modal flip');
  });

  test('tile flip', async ({ page, context }) => {
    await openScreen(page, context, 'binder', { worstCase: true });
    const tile = page
      .locator('.card-tile')
      .filter({ has: page.locator('.ct-flip') })
      .first();
    // A small tile hides Flip at rest, so focus the card: that keeps Flip raised with the
    // strip while the pointer leaves.
    await tile.locator('.card-open').focus();
    await check(tile.locator('.ct-flip'), 'tile flip');
  });

  test('search result flip', async ({ page, context }) => {
    const [front, back] = deck.cards;
    const card = { ...front.cardDetails, imageUriNormalBack: back.cardDetails.imageUriNormal };
    await page.route('**/api/cards/search*', (r) => r.fulfill({ json: [card] }));
    await openRoute(page, context, ROUTES.find((r) => r.id === 'home')!);
    await page.locator('app-home .search-input').fill(card.name);
    await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
    await check(page.locator('.card-flip-btn'), 'search flip');
  });

  test('home filter sections', async ({ page, context }) => {
    await openRoute(page, context, ROUTES.find((r) => r.id === 'home')!);
    await phone(page);
    await check(page.locator('.fx-toggle'), 'facets');
  });

  for (const kind of ['deck', 'collection'])
    test('empty ' + kind + ' Add cards', async ({ page, context }) => {
      await routeFixtures(page);
      const empty =
        kind === 'deck'
          ? { ...deck, cards: [] }
          : {
              ...collection,
              cards: [],
              pageData: { ...collection.pageData, total: 0, totalRows: 0 },
            };
      const path = '/' + kind + '/' + empty.id;
      const api =
        kind === 'deck' ? `**/api/decks/${deck.id}` : `**/api/collections/${collection.id}/query`;
      await page.route(api, (r) => r.fulfill({ json: empty }));
      await openRoute(page, context, {
        id: kind + '-empty',
        path,
        ready: '.detail-header .back-btn',
        signedIn: true,
      });
      const add = page.locator('.empty-state .add-btn-primary');
      await expect(add).toBeVisible();
      // The search panel it opens docks beside the list and narrows it.
      await check(add, kind + '-empty', true);
    });

  test('post actions', async ({ page, context }) => {
    await routeFixtures(page);
    await page.route('**/api/forum/' + FORUM_POST + '*', (r) =>
      r.fulfill({ contentType: 'application/json', body: forumPost('fixture-planeswalker') }),
    );
    await openRoute(page, context, {
      id: 'forum-post',
      path: '/forum/' + FORUM_POST,
      ready: '.post-menu .content-menu-btn',
      signedIn: true,
    });
    await check(page.locator('.post-menu .content-menu-btn'), 'post');
  });

  for (const mode of ['grid', 'text'])
    test(mode + ' card selection', async ({ page, context }) => {
      await openScreen(page, context, 'binder');
      if (mode === 'text') {
        const view = await openDialog(page, 'View');
        await view.getByRole('radio', { name: 'Text' }).click();
        await view.getByRole('button', { name: 'Done' }).click();
      }
      await page.locator('.collection-select').click();
      const selected = await check(
        page.locator(mode === 'grid' ? '.tile-select' : '.col-text-row').first(),
        mode,
      );
      if (mode === 'grid') {
        const view = await openDialog(page, 'View');
        await view.getByRole('radio', { name: 'Text' }).click();
        await view.getByRole('button', { name: 'Done' }).click();
        const tick = page.locator('.col-text-row[aria-pressed="true"] .col-text-check');
        await expect(tick).toBeVisible();
        expect((await measure(tick)).fill).toBe(selected.fill);
      }
    });

  test('binder Build moves to the list and stays pressed', async ({ page, context }) => {
    await openScreen(page, context, 'binder');
    await openDialog(page, 'View');
    await check(page.locator('.build-toggle:visible').first(), 'Build');
  });

  test('binder grouping select', async ({ page, context }) => {
    await openScreen(page, context, 'binder');
    const view = await openDialog(page, 'View');
    await check(view.locator('.asm-btn').first(), 'group');
  });
  test('collection history table', async ({ page, context }) => {
    await openScreen(page, context, 'binder');
    await page.locator('.insights-btn').click();
    await check(page.locator('app-collection-value-chart .view-btn'), 'value-table');
  });
  test('printing price table', async ({ page, context }) => {
    await openScreen(page, context, 'binder');
    const modal = await openDialog(page, 'Card modal');
    await modal.getByRole('tab', { name: 'Prices' }).click();
    await check(modal.locator('app-card-prices-panel .view-btn'), 'price-table');
  });
  test('printing flip', async ({ page, context }) => {
    await routeFixtures(page);
    await openFirstCard(page, context, 'collection', (own) => [
      { ...own, imageUriNormalBack: own['imageUriNormal'] },
      { ...own, scryfallId: deck.cards[0].scryfallId },
    ]);
    await check(page.locator('.chip-dfc-badge').first(), 'printing');
  });
  for (const [form, width] of [
    ['steppers', 200],
    ['one button', 80],
  ] as const) {
    test('tile finish menu with ' + form, async ({ page, context }) => {
      await fonts(page, 'dejavu');
      await routeFixtures(page);
      await serve(page, { rows: [signetRow({ ...NONE, quantityFoil: 2 })], writes: [] });
      await servePrintings(page);
      await page.route('**/api/cards/search*', (r) => r.fulfill({ json: [signetCard()] }));
      await openRoute(page, context, {
        id: 'collection-detail',
        path: '/collection/' + BINDER,
        ready: '.card-wrap',
        signedIn: true,
      });
      const tile = page.locator(`.card-wrap[data-card-id="${ROW}"] .card-tile`);
      await expect(tile).toBeVisible();
      await tile.evaluate((el, w) => {
        el.closest<HTMLElement>('.card-grid')!.style.gridTemplateColumns = '1fr';
        (el as HTMLElement).style.width = w + 'px';
        el.scrollIntoView({ block: 'end' });
      }, width);
      // Keep the strip raised even when check moves the mouse away.
      await tile.locator('.card-open').focus();
      const strip = tile.locator('.card-bottom');
      await expect(strip).toHaveCSS('opacity', '1');
      const bar = strip.getByRole('group', { name: 'Copies of Arcane Signet' });
      for (const step of ['.fc-dec', '.fc-inc'])
        await expect(bar.locator(step)).toBeVisible({ visible: form === 'steppers' });
      await check(bar.locator('.fc-pick[aria-haspopup="menu"]'), 'finish');
      await expect(
        page.getByRole('menu', { name: 'Finish and printing of Arcane Signet' }),
      ).toBeVisible();
      await expect(strip).toHaveCSS('opacity', '1');
    });
  }

  const deckButtons = {
    Format: '.format-btn',
    Singleton: '.cp-check.bad-singleton',
    Legality: '.cp-check.bad-banned',
    Identity: '.cp-check.bad-color-id',
    Bracket: '.cp-bracket',
    Grid: '.cgf-menu-btn',
    AddCards: '.vbar-add-btn',
    Stats: '.tool-btn[title="Stats"]',
    Commander: '.tool-btn--cmdr',
    Mana: '.tool-btn--mana',
    Refine: '.tool-btn--refine',
    Suggest: '.tool-btn--suggest',
    Keep: '.rf-keep',
    Suggestions: '.sugg-chip[aria-pressed]',
    Build: '.build-toggle',
  };
  for (const [name, selector] of Object.entries(deckButtons))
    test('deck ' + name, async ({ page, context }) => {
      await routeFixtures(page);
      const [sprite, land] = deck.cards;
      const legality = {
        isLegal: false,
        issues: [],
        cards: [
          {
            oracleId: sprite.oracleId,
            issues: ['TooManyCopies', 'Banned', 'ColorIdentity'],
            outsideColors: ['U'],
          },
        ],
      };
      const commander = {
        ...land,
        quantity: 1,
        cardDetails: {
          ...land.cardDetails,
          name: 'Tymna the Weaver',
          cardTypes: ['Creature'],
          supertypes: ['Legendary'],
        },
      };
      await page.route('**/api/decks/' + deck.id, (r) =>
        r.fulfill({
          json: {
            ...deck,
            format: 'commander',
            commanderOracleId: commander.oracleId,
            cards: [commander, sprite],
            legality,
          },
        }),
      );
      await page.route('**/api/decks/mana-tune', (r) =>
        r.fulfill({ json: { advice: [], landSuggestions: [] } }),
      );
      await openRoute(page, context, {
        id: 'commander-deck',
        path: '/deck/' + deck.id,
        ready: '.tool-btn--cmdr',
        signedIn: true,
      });
      if (name === 'Grid') await phone(page);
      if (name === 'Singleton') {
        const desktop = page.viewportSize()!;
        await resize(page, { width: 320, height: 667 });
        await settleLayout(page);
        const row = page.locator('.vbar-checks');
        const [sibling] = await tokenDump(row.locator('span.cp-check').first());
        const chips = await tokenDump(row.locator('button.cp-check'), 'deck-validation-320');
        const available = await row.evaluate((el) => el.clientWidth);
        expect(chips).toHaveLength(3);
        for (const chip of chips) {
          expect.soft(chip.fontSize, chip.element).toBe(sibling.fontSize);
          expect.soft(chip.box.height, chip.element).toBe(sibling.box.height);
          expect.soft(chip.box.width, chip.element).toBeLessThanOrEqual(available);
        }
        await resize(page, desktop);
        await settleLayout(page);
      }
      if (
        name === 'Build' &&
        !(await page.locator('app-card-grid-filters .build-toggle').isVisible())
      )
        await page.locator('.cgf-menu-btn').click();
      if (name === 'Bracket') await page.locator('.tool-btn--cmdr:visible').first().click();
      if (name === 'Keep') {
        await page.route('**/api/decks/*/ai-refine', (r) =>
          r.fulfill({
            json: { deckSizeBefore: 5, swaps: [{ out: 'Island', in: 'Swamp', why: 'Mana' }] },
          }),
        );
        await page.locator('.tool-btn--refine:visible').first().click();
        await page.locator('.rf-intro button').click();
      }
      if (name === 'Suggestions') {
        const row = {
          card: sprite.cardDetails,
          scryfallId: sprite.scryfallId,
          name: sprite.cardDetails.name,
          score: 82,
          reason: 'Flash',
        };
        const lists = { latestSet: [row], topSynergy: [row], gameChangers: [row] };
        await page.route('**/api/decks/suggestions/stream', (r) =>
          r.fulfill({
            contentType: 'text/event-stream',
            body: 'event: final\ndata: ' + JSON.stringify(lists) + '\n\n',
          }),
        );
        await page.route('**/api/cards/candidates*', (r) =>
          r.fulfill({
            json: { total: 1, cards: [{ ...row, setCode: 'dsk', setName: 'Duskmourn' }] },
          }),
        );
        await page.route('**/api/decks/synergy/batch', (r) => r.fulfill({ json: [] }));
        await page.locator('.tool-btn--suggest:visible').first().click();
        await page.locator('.sugg-generate-btn').click();
        await page.locator('.sugg-more-btn').first().click();
      }
      if (name === 'Build') {
        // Build replaces the toolbar, so its open state is the workspace and its close
        // button, not a pressed toggle (MtgEngine#853).
        const toggle = page.locator(selector + ':visible').first();
        await expect(toggle).toHaveAttribute('aria-pressed', 'false');
        await toggle.click();
        const build = page.locator('app-deck-build');
        await expect(build.locator('.workspace')).toBeVisible();
        const close = build.getByRole('button', { name: /^(Close Build|Done)$/ });
        await expect(close).toBeVisible();
        await close.click();
        await expect(build).toHaveCount(0);
        return;
      }
      await check(
        page.locator(selector + ':visible').first(),
        name,
        selector.startsWith('.tool-btn'),
      );
    });

  for (const findings of [false, true])
    test(findings ? 'builder findings' : 'builder colour', async ({ page, context }) => {
      await routeFixtures(page);
      if (findings)
        await page.addInitScript((user) => {
          const assessment = {
            verdict: 'Review',
            facts: { colorSources: [] },
            findings: [{ area: 'Mana', severity: 'low', finding: 'Add lands' }],
          };
          const plan = {
            commanderName: 'Tymna',
            commanderOracleId: 'tymna',
            cards: [],
            assessment,
          };
          const draft = {
            version: 1,
            brief: '',
            colors: [],
            bracket: 2,
            ownedOnly: false,
            step: 'plan',
            suggestions: [],
            picked: null,
            plan,
            saveAttemptDeckId: null,
            stageLabel: '',
            stageStep: 0,
          };
          localStorage.setItem(
            'compleat.draft.v1.' + user + '.builder.current',
            JSON.stringify(draft),
          );
        }, FIXTURE_USER);
      const ready = findings ? '.ab-assess-toggle' : '.ab-color';
      await openRoute(page, context, { id: 'builder', path: '/deck/build', ready, signedIn: true });
      await check(page.locator(ready).first(), findings ? 'findings' : 'builder-color');
    });
  test('long tile name', async ({ page, context }) => {
    await fonts(page, 'dejavu');
    await openScreen(page, context, 'binders', { worstCase: true });
    await phone(page);
    await textScale(page, 2);
    await check(page.locator('.name-toggle').first(), 'name');
  });

  test('deck privacy', async ({ page, context }) => {
    await routeFixtures(page);
    for (const path of ['account/sessions', 'safety/hidden', 'safety/blocks'])
      await page.route('**/api/' + path, (r) => r.fulfill({ json: [] }));
    await page.route('**/api/account/deck-privacy', (r) =>
      r.fulfill({ json: { hideProfileDecks: r.request().method() === 'PUT' } }),
    );
    await openRoute(page, context, {
      id: 'privacy',
      path: '/account/security',
      ready: '#deck-privacy',
      signedIn: true,
    });
    await check(page.locator('#deck-privacy'), 'privacy');
  });
});

test('binder suggestions keep the field fill and single focus edge through Escape', async ({
  page,
  context,
}) => {
  await openScreen(page, context, 'binder');
  const input = page.locator('app-binder-search .filter-input:visible').first();
  for (const forcedColors of ['none', 'active'] as const) {
    await page.emulateMedia({ forcedColors });
    await input.blur();
    await settle(input);
    const fill = await input.evaluate((el) => getComputedStyle(el).backgroundColor);
    if (forcedColors === 'none') expect(fill).toBe('rgb(27, 27, 31)');
    const color =
      forcedColors === 'none'
        ? 'rgb(184, 0, 224)'
        : await input.evaluate((el) => {
            const probe = document.createElement('span');
            probe.style.cssText = 'outline: 2px solid Highlight';
            el.after(probe);
            const highlight = getComputedStyle(probe).outlineColor;
            probe.remove();
            return highlight;
          });
    await input.fill('a');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    for (const expanded of [true, false]) {
      if (!expanded) await input.press('Escape');
      await expect(input).toHaveAttribute('aria-expanded', String(expanded));
      await expect(input).toBeFocused();
      await expect(input).toHaveValue('a');
      await settle(input);
      expect
        .soft(
          await input.evaluate((el) => {
            const s = getComputedStyle(el);
            return [
              s.backgroundColor,
              s.borderTopColor,
              s.borderTopWidth,
              s.outlineColor,
              s.outlineWidth,
              s.outlineOffset,
              s.boxShadow,
            ];
          }),
        )
        .toEqual([fill, color, '1px', color, '2px', '-2px', 'none']);
    }
  }
});

test('Glossary width keeps Load more across the sidebar between its two gutters', async ({
  page,
  context,
}) => {
  await fonts(page, 'dejavu');
  const entries = Array.from({ length: 50 }, (_, i) => ({
    term: `Term ${i + 1}`,
    definition: 'Definition',
  }));
  await page.route('**/api/rules/glossary?*', (r) =>
    r.fulfill({ json: { total: 739, page: 1, pageSize: 50, entries } }),
  );
  await openRoute(page, context, ROUTES.find((r) => r.id === 'kb')!);
  await page.getByText('Glossary', { exact: true }).click();
  const more = page.locator('.kb-more');
  await expect(more).toContainText('50 of 739');
  for (const width of [375, 1280]) {
    await resize(page, { width, height: width === 375 ? 667 : 800 });
    await settleLayout(page);
    await more.scrollIntoViewIfNeeded();
    await capture(page, `glossary-${width}`, page.locator('.kb-sidebar'));
    const [actual, available] = await more.evaluate((button) => [
      button.getBoundingClientRect().width,
      button.closest('.kb-sidebar')!.clientWidth - 32,
    ]);
    expect.soft(actual, `Load more at ${width}`).toBeCloseTo(available, 0);
  }
});

/** The chosen radio of every group on screen must be painted unlike each of its siblings. */
async function chosenLooksChosen(page: Page, names: string[]) {
  await page.mouse.move(0, 0);
  await page
    .locator(':focus')
    .evaluateAll((els) => els.forEach((el) => (el as HTMLElement).blur()));
  for (const name of names) {
    const options = page.getByRole('radiogroup', { name, exact: true }).getByRole('radio');
    await settle(page);
    const looks = await options.evaluateAll((radios) =>
      radios.map((radio) => {
        const s = getComputedStyle(radio);
        let paint = [s.backgroundColor, s.borderColor, s.color, s.boxShadow].join('|');
        // Forced colours drop tints and shadows: only the system fill marks a choice there.
        if (matchMedia('(forced-colors: active)').matches) {
          const probe = radio.appendChild(document.createElement('i'));
          probe.style.cssText = 'forced-color-adjust: none; color: Highlight';
          paint = String(s.backgroundColor === getComputedStyle(probe).color);
          probe.remove();
        }
        return { chosen: radio.getAttribute('aria-checked') === 'true', paint };
      }),
    );
    // A word, not the icon font's private-use glyph.
    for (const option of await options.all())
      await expect.soft(option, `${name}: spoken name`).toHaveAccessibleName(/^[A-Z]/);
    const on = looks.filter((l) => l.chosen);
    expect(on.length, `${name}: one chosen option`).toBe(1);
    expect(looks.length, `${name}: more than one option`).toBeGreaterThan(1);
    for (const off of looks.filter((l) => !l.chosen))
      expect(off.paint, `${name}: chosen and not chosen look the same`).not.toBe(on[0].paint);
  }
}

for (const id of ['home', 'forum', 'forum-post', 'deck-detail']) {
  test(`the chosen option is painted on ${id}`, async ({ page, context }) => {
    await routeFixtures(page);
    await sweepFixtures(page, id);
    const route = ROUTES.find((r) => r.id === id) ?? {
      id,
      path: id === 'forum-post' ? `/forum/${FORUM_POST}` : `/deck/${deck.id}`,
      ready:
        id === 'forum-post'
          ? 'app-forum-detail h1'
          : 'app-deck-detail .cgf-menu-btn:visible, app-deck-detail .cgf-controls-line:visible',
      signedIn: true,
    };
    await openRoute(page, context, route);
    // Narrow screens keep these controls behind a menu button.
    const menu = async () => {
      const button = page.locator('.cgf-menu-btn, .ff-menu-btn, .filter-toggle').first();
      if ((await button.isVisible()) && (await button.getAttribute('aria-expanded')) !== 'true')
        await button.click();
    };
    await menu();
    if (id === 'home') return chosenLooksChosen(page, ['Sort']);
    if (id === 'forum') return chosenLooksChosen(page, ['Sort', 'Layout']);
    if (id === 'forum-post') return chosenLooksChosen(page, ['Layout']);
    await page.getByRole('radio', { name: 'List view' }).click();
    await menu();
    await chosenLooksChosen(page, ['Layout', 'List display']);
    await page.getByRole('radio', { name: 'Visual view' }).click();
    await menu();
    await chosenLooksChosen(page, ['Layout', 'Card density', 'Group direction']);
    await page.getByRole('radio', { name: 'Free arrange' }).click();
    await menu();
    await chosenLooksChosen(page, ['Layout', 'Card density']);
  });
}
