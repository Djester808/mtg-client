import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { textScale } from './support/kit';
import { noUnansweredApi, openRoute } from './support/open-route';
import { settle } from './support/settle';
import { resize } from './support/sweep';

// The collection's View popover and phone sheet on the control system (MtgEngine#451). Swept
// 320-1280 px in 20 px steps with a mouse (desktop-1280) and with touch (se-375): every option
// of the Layout and Show segments is a `--ctl-h` target, the popover wears the control radius,
// the popover shadow and the page surface, its spacing is on the 4 px scale, Reset view is on
// screen whenever the screen can hold the panel, Build is its own toggle and not a third
// layout, the panel has one select style, and Done and Reset view never trade places.
//
// PW_FONT_BODY draws the app in another face, as CI's Linux runner does (DejaVu Sans, about
// 18 % wider than Segoe UI): `PW_FONT_BODY="DejaVu Sans" npx playwright test collection-view`.

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const route = {
  id: 'collection-detail',
  path: `/collection/${BINDER}`,
  ready: '.card-wrap',
  signedIn: true,
};
const detail = readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8');

async function answerDetail(page: Page): Promise<void> {
  const json = (body: string) => ({ contentType: 'application/json', body });
  await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill(json(detail)));
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
  await page.route('**/api/collections/*/filter-choices', (r) =>
    r.fulfill({ json: { types: ['Creature'], tags: [] } }),
  );
  for (const card of JSON.parse(detail).cards) {
    await page.route(`**/api/cards/${card.oracleId}/printings`, (r) => r.fulfill(json('[]')));
  }
  const face = process.env['PW_FONT_BODY'];
  if (face)
    await page.addInitScript((f) => {
      addEventListener('DOMContentLoaded', () =>
        document.documentElement.style.setProperty('--font-body', `"${f}"`),
      );
    }, face);
}

async function openView(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^View:/ }).click();
  await expect(page.getByRole('dialog', { name: 'View', exact: true })).toBeVisible();
  await settle(page);
}

/** What the sweep checks, measured in the open panel. */
function measure(page: Page) {
  return page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>('app-collection-view .view-panel')!;
    const css = getComputedStyle(panel);
    // A token's value as the browser resolves it, through a probe that wears it.
    const resolve = (prop: string, value: string) => {
      const probe = document.createElement('div');
      probe.style.setProperty(prop, value);
      document.body.append(probe);
      const out = getComputedStyle(probe).getPropertyValue(prop);
      probe.remove();
      return out;
    };
    const px = (v: string) => parseFloat(v);
    const box = panel.getBoundingClientRect();
    const footer = panel.querySelector('footer')!.getBoundingClientRect();
    const segments = Array.from(
      panel.querySelectorAll<HTMLElement>('.display-toggle > button'),
      (b) => b.getBoundingClientRect().height,
    );
    const margins = Array.from(
      panel.querySelectorAll<HTMLElement>(
        '.sort-line, .size-line, .layout-line, .display-toggle, app-select-menu',
      ),
      (e) => px(getComputedStyle(e).marginTop),
    );
    const text = (sel: string) =>
      Array.from(panel.querySelectorAll<HTMLElement>(sel))
        .filter((b) => b.offsetParent !== null)
        .map((b) => b.textContent!.trim());
    return {
      ctlH: px(resolve('height', 'var(--ctl-h)')),
      radius: css.borderTopLeftRadius,
      wantRadius: resolve('border-top-left-radius', 'var(--ctl-radius)'),
      shadow: css.boxShadow,
      wantShadow: resolve('box-shadow', 'var(--ctl-popover-shadow)'),
      background: css.backgroundColor,
      wantBackground: resolve('background-color', 'var(--bg-surface)'),
      spacing: [px(css.rowGap), px(getComputedStyle(panel.querySelector('footer')!).paddingTop)],
      margins,
      segments,
      // Whether the whole panel fits between View's button and the foot of the screen.
      fits:
        panel.scrollHeight <=
        innerHeight - 16 - document.querySelector('.view-trigger')!.getBoundingClientRect().bottom,
      buttonBottom: document.querySelector('.view-trigger')!.getBoundingClientRect().bottom,
      inner: panel.scrollHeight - panel.clientHeight,
      footerBottom: footer.bottom,
      panelBottom: box.bottom,
      top: box.top,
      header: text('header button'),
      footer: text('footer button'),
      // The hint under Layout sits a 4 px step below its control, as each label sits above.
      hintGap:
        panel.querySelector('.layout-line + small')!.getBoundingClientRect().top -
        panel.querySelector('.layout-line')!.getBoundingClientRect().bottom,
      nativeSelects: panel.querySelectorAll('select').length,
      selects: panel.querySelectorAll('app-select-menu .asm-btn').length,
      overflow: document.documentElement.scrollWidth - innerWidth,
    };
  });
}

for (const project of ['desktop-1280', 'se-375']) {
  test(`View panel on the control system from 320 to 1280 px (${project === 'se-375' ? 'touch' : 'mouse'})`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== project, 'one project per pointer sweeps every width');
    test.setTimeout(240_000);
    await answerDetail(page);
    const api = await openRoute(page, context, route);
    const touch = !!info.project.use.hasTouch;
    for (let width = 320; width <= 1280; width += 20) {
      await resize(page, { width, height: 800 });
      await openView(page);
      const m = await measure(page);
      const at = `${width} px`;
      expect.soft(m.ctlH, `${at}: --ctl-h`).toBe(touch || width < 640 ? 44 : 36);
      for (const h of m.segments)
        expect.soft(h, `${at}: segment option height`).toBeGreaterThanOrEqual(m.ctlH);
      for (const v of [...m.spacing, ...m.margins])
        expect.soft(v % 4, `${at}: spacing ${v} px off the 4 px scale`).toBe(0);
      expect.soft(m.background, `${at}: surface`).toBe(m.wantBackground);
      expect.soft(m.shadow, `${at}: shadow`).toBe(m.wantShadow);
      if (width >= 640) {
        expect.soft(m.radius, `${at}: radius`).toBe(m.wantRadius);
        // Under its button, never over it: where the room there holds it, it does not
        // scroll; where it does not, it scrolls inside that room (MtgEngine#1089).
        if (m.fits) {
          expect.soft(m.inner, `${at}: inner scroll`).toBeLessThanOrEqual(0);
          expect
            .soft(m.footerBottom, `${at}: Reset view inside the panel`)
            .toBeLessThanOrEqual(m.panelBottom);
        }
        expect.soft(m.panelBottom, `${at}: panel on screen`).toBeLessThanOrEqual(800);
        expect.soft(m.top, `${at}: panel top`).toBeGreaterThanOrEqual(m.buttonBottom);
      }
      expect.soft(m.header, `${at}: header actions`).toEqual(['Done']);
      expect.soft(m.footer, `${at}: footer actions`).toEqual(['Reset view']);
      expect.soft(m.hintGap, `${at}: hint under Layout`).toBeCloseTo(4, 0);
      expect.soft(m.nativeSelects, `${at}: native selects`).toBe(0);
      expect.soft(m.selects, `${at}: app selects`).toBe(2);
      expect.soft(m.overflow, `${at}: page overflow`).toBe(0);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'View', exact: true })).toBeHidden();
    }
    noUnansweredApi(api);
  });
}

test('the phone sheet keeps its foot off the home indicator through --safe-bottom', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'phone sheet');
  await answerDetail(page);
  await openRoute(page, context, route);
  await page.evaluate(() => document.documentElement.style.setProperty('--safe-bottom', '40px'));
  await openView(page);
  await expect(page.locator('app-collection-view .view-panel')).toHaveCSS('padding-bottom', '40px');
});

test('no segment option breaks inside a word at 320 px and 200% text', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375', 'narrow phone');
  await resize(page, { width: 320, height: 568 });
  await answerDetail(page);
  await openRoute(page, context, route);
  await textScale(page, 2);
  await openView(page);
  const brokenWords = () =>
    page.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLElement>('app-collection-view .display-toggle > button'),
      ).flatMap((b) => {
        // Each word's own line boxes: more than one means the word was split.
        const text = b.firstChild!;
        const words = [...b.textContent!.matchAll(/\S+/g)];
        return words
          .filter((w) => {
            const range = document.createRange();
            const start = w.index! + (text.textContent!.length - b.textContent!.length);
            range.setStart(text, start);
            range.setEnd(text, start + w[0].length);
            return new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top))).size > 1;
          })
          .map((w) => w[0]);
      }),
    );
  // Grid: four Show options; List: Thumbnail and Text.
  expect(await brokenWords()).toEqual([]);
  const sizes = await page.evaluate(() => {
    const px = (s: string) =>
      getComputedStyle(document.querySelector(`app-collection-view ${s}`)!).fontSize;
    const note = document.querySelector('app-collection-view footer small')!;
    return {
      layout: px('[aria-label="Layout"] button'),
      build: px('app-build-toggle button'),
      // The note under Reset view, not a one-word column beside it.
      noteWidth: note.getBoundingClientRect().width,
    };
  });
  expect(sizes.layout).toBe(sizes.build);
  expect(sizes.noteWidth).toBeGreaterThan(200);
  await page
    .getByRole('dialog', { name: 'View', exact: true })
    .getByRole('radio', { name: 'List', exact: true })
    .click();
  await expect(page.getByRole('radio', { name: 'Thumbnail' })).toBeVisible();
  expect(await brokenWords()).toEqual([]);
});

test('Build is its own toggle, not a third layout, and Layout has two options', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'touch and mouse');
  await answerDetail(page);
  await openRoute(page, context, route);
  const trigger = page.getByRole('button', { name: /^View:/ });
  await trigger.press('Enter');
  const view = page.getByRole('dialog', { name: 'View', exact: true });
  const layout = view.getByRole('radiogroup', { name: 'Layout' });
  await expect(layout.getByRole('radio')).toHaveText(['List', 'Grid']);
  // The panel grows .98 -> 1 (ctl-popover-in) and boundingBox() reads the transformed box, so two
  // reads on different frames differ by a fraction of a pixel (MtgEngine#553). Measure at rest.
  await settle(page);
  const thumb = await layout.evaluate((g) => {
    const t = g.querySelector('.ctl-seg-thumb')!.getBoundingClientRect();
    const grid = g.querySelectorAll('button')[1].getBoundingClientRect();
    return { left: t.left - grid.left, width: t.width - grid.width };
  });
  // The thumb sits on Grid, the chosen layout, and is one option wide.
  expect(Math.abs(thumb.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(thumb.width)).toBeLessThanOrEqual(1);
  const build = view.getByRole('button', { name: 'Build', exact: true });
  await expect(build).toHaveAttribute('aria-pressed', 'false');
  // Same height as the segment it sits beside.
  const [b, s] = await Promise.all([build.boundingBox(), layout.boundingBox()]);
  expect(b!.height).toBe(s!.height);
  await build.press('Enter');
  await expect(view).toBeHidden();
  const back = page.locator('.side-list-header').getByRole('button', { name: 'Build' });
  await expect(back).toHaveAttribute('aria-pressed', 'true');
  await back.press('Enter');
  await expect(trigger).toBeFocused();
});

test('card size: themed track, the shared focus ring and a reason on each disabled stepper', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'keyboard');
  await answerDetail(page);
  await openRoute(page, context, route);
  await openView(page);
  const view = page.getByRole('dialog', { name: 'View', exact: true });
  const slider = view.getByRole('slider', { name: 'Card size' });
  await slider.focus();
  await page.keyboard.press('Home');
  await expect(slider).toHaveValue('50');
  await expect(slider).toHaveCSS('outline', /2px solid/);
  await expect(slider).toHaveCSS('outline-offset', '2px');
  const out = view.getByRole('button', { name: 'Zoom out' });
  await expect(out).toBeDisabled();
  await expect(out).toHaveAttribute('title', 'Cards are at the smallest size');
  await page.keyboard.press('End');
  await expect(slider).toHaveValue('200');
  const zoomIn = view.getByRole('button', { name: 'Zoom in' });
  await expect(zoomIn).toBeDisabled();
  await expect(zoomIn).toHaveAttribute('title', 'Cards are at the largest size');
  // The track is the strong border token, not the platform's light grey.
  const track = await slider.evaluate((el) => getComputedStyle(el).appearance);
  expect(track).toBe('none');
});
