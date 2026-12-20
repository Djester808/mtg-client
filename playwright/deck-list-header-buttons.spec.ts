import { expect, test, type Page } from '@playwright/test';
import { DEJAVU_200, setLook, type Look } from './support/look';
import { openRoute } from './support/open-route';
import { settle } from './support/settle';
import { resize } from './support/sweep';

// The deck list header's Import, Build with AI and New Deck (MtgEngine#450). They drew an 11 px
// uppercase display-face label, 44 px tall on every screen, on a hard-coded purple fill. They
// are `ctl-button`s now, New Deck the `primary` one, like the dialogs below them (MtgEngine#183):
// the controls' label, `--ctl-h` tall (36 px with a mouse, 44 px on touch or at phone width), and
// the row reflows by whole buttons from 320 px to 1920 px at 200% text in a wide face.
// Touch is read from the project's `hasTouch`, never from its name. Every project runs it.

const route = { id: 'deck', path: '/deck', ready: '.deck-card', signedIn: true };
const NAMES = ['Import', 'Build with AI', 'New Deck'];
const LOOKS: Look[] = [{ font: '', scale: 1 }, { font: DEJAVU_200.font, scale: 1 }, DEJAVU_200];

/** `--ctl-h`: 44 px on touch or below $bp-phone (640 px), 36 px with a mouse. */
const wantHeight = (hasTouch: boolean | undefined, width: number) =>
  hasTouch || width < 640 ? 44 : 36;

function headerButtons(page: Page) {
  const actions = page.locator('.list-header .header-actions');
  return NAMES.map((name) =>
    actions.getByRole(name === 'Build with AI' ? 'link' : 'button', { name }),
  );
}

/** What a control button reads as: the same role, whichever control wears it. */
const readControl = (n: HTMLElement) => {
  const s = getComputedStyle(n);
  return {
    height: n.getBoundingClientRect().height,
    transform: s.textTransform,
    spacing: s.letterSpacing,
    size: s.fontSize,
    weight: s.fontWeight,
    clipped: n.scrollWidth > n.clientWidth + 1,
  };
};

test('header buttons are control buttons: label, height, radius, primary New Deck', async ({
  page,
  context,
}, info) => {
  await openRoute(page, context, route);
  const { hasTouch } = info.project.use;
  const [imp, build, create] = headerButtons(page);
  for (const look of LOOKS) {
    await setLook(page, look);
    await settle(page);
    const at = `${look.scale * 100}% ${look.font ? 'dejavu' : 'system'}`;
    const want = wantHeight(hasTouch, page.viewportSize()!.width);
    const radius = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.borderRadius = 'var(--ctl-radius)';
      document.body.append(probe);
      const r = getComputedStyle(probe).borderRadius;
      probe.remove();
      return r;
    });
    const reads = [];
    for (const [button, name] of [
      [imp, 'Import'],
      [build, 'Build with AI'],
      [create, 'New Deck'],
    ] as const) {
      const read = await button.evaluate((n) => {
        const s = getComputedStyle(n);
        return {
          height: n.getBoundingClientRect().height,
          transform: s.textTransform,
          spacing: s.letterSpacing,
          family: s.fontFamily,
          radius: s.borderRadius,
          fill: s.backgroundColor,
          clipped: n.scrollWidth > n.clientWidth + 1,
        };
      });
      const where = `${at}, ${name}`;
      expect(read.height, `${where}: height`).toBeCloseTo(want, 0);
      expect(read.transform, `${where}: sentence case`).toBe('none');
      expect(read.spacing, `${where}: letter spacing`).toBe('normal');
      expect(read.radius, `${where}: radius`).toBe(radius);
      expect(read.clipped, `${where}: label fits`).toBe(false);
      reads.push(read);
    }
    // ← Home is in the same row: one label style and one height for the whole header.
    const home = await page.locator('.list-header .back-btn').evaluate(readControl);
    const import_ = await imp.evaluate(readControl);
    expect(home.height, `${at}: ← Home height`).toBeCloseTo(want, 0);
    expect(home.transform, `${at}: ← Home sentence case`).toBe('none');
    expect(home.spacing, `${at}: ← Home letter spacing`).toBe('normal');
    expect(home.size, `${at}: ← Home size`).toBe(import_.size);
    expect(home.weight, `${at}: ← Home weight`).toBe(import_.weight);
    expect(reads[0].family, `${at}: Import wears the body face`).toBe(
      await page.evaluate(() => getComputedStyle(document.body).fontFamily),
    );
    // Two roles: New Deck is the accent's fill, the others are not. Forced colours repaints
    // every fill in one system colour, so there is nothing to tell apart there.
    const forced = await page.evaluate(() => matchMedia('(forced-colors: active)').matches);
    if (!forced) {
      expect(reads[2].fill, `${at}: New Deck is the accent`).not.toBe(reads[0].fill);
      expect(reads[1].fill, `${at}: Build with AI is not the accent`).toBe(reads[0].fill);
    }
  }
});

test('header reflows by whole buttons every 20 px from 320 to 1920, 100% and 200% text', async ({
  page,
  context,
}, info) => {
  await openRoute(page, context, route);
  const { hasTouch } = info.project.use;
  const height = page.viewportSize()!.height;
  const problems: string[] = [];
  for (const scale of [1, 2]) {
    await setLook(page, { font: DEJAVU_200.font, scale });
    for (let width = 320; width <= 1920; width += 20) {
      await resize(page, { width, height });
      await settle(page);
      const want = wantHeight(hasTouch, width);
      const found = await page.evaluate(
        ({ names, want: h }) => {
          const out: string[] = [];
          const doc = document.documentElement;
          if (doc.scrollWidth > innerWidth) out.push(`page scrolls sideways (${doc.scrollWidth})`);
          const header = document.querySelector('.list-header')!;
          const hr = header.getBoundingClientRect();
          if (header.scrollWidth > header.clientWidth + 1) out.push('header content overflows');
          const boxes: { name: string; r: DOMRect }[] = [];
          for (const name of names) {
            const n = Array.from(
              document.querySelectorAll('.list-header .header-actions > *'),
            ).find((e) => (e.textContent ?? '').includes(name)) as HTMLElement | undefined;
            if (!n) {
              out.push(`${name}: missing`);
              continue;
            }
            const r = n.getBoundingClientRect();
            boxes.push({ name, r });
            if (r.left < hr.left - 0.5 || r.right > hr.right + 0.5)
              out.push(`${name}: outside the header (${r.left}..${r.right})`);
            if (r.left < -0.5 || r.right > innerWidth + 0.5) out.push(`${name}: off screen`);
            if (n.scrollWidth > n.clientWidth + 1) out.push(`${name}: label clipped`);
            if (Math.abs(r.height - h) > 0.5 && r.height < h) out.push(`${name}: ${r.height} tall`);
          }
          // On a phone the cluster is the width of the header and its buttons share each row:
          // none is left a small button alone at the start of a line (New Deck, the primary,
          // was).
          if (innerWidth < 640) {
            const right = document
              .querySelector('.list-header .header-actions')!
              .getBoundingClientRect().right;
            for (const { name, r } of boxes) {
              const rowEnd = Math.max(
                ...boxes.filter((o) => Math.abs(o.r.top - r.top) < 1).map((o) => o.r.right),
              );
              if (Math.abs(rowEnd - right) > 0.5)
                out.push(`${name}: its row stops short of the header's edge`);
            }
          }
          // At any width, a button alone on its row takes the whole row: New Deck, the primary,
          // sat 202 px wide at the start of a third line at 640 and 800 px, 200% text (#578).
          const cluster = document
            .querySelector('.list-header .header-actions')!
            .getBoundingClientRect();
          for (const { name, r } of boxes) {
            const alone = boxes.every((o) => o.name === name || Math.abs(o.r.top - r.top) > 1);
            if (alone && Math.abs(r.width - cluster.width) > 0.5)
              out.push(`${name}: alone in a partial row (${r.width} of ${cluster.width})`);
          }
          for (const [i, a] of boxes.entries())
            for (const b of boxes.slice(i + 1))
              if (
                a.r.left < b.r.right - 0.5 &&
                b.r.left < a.r.right - 0.5 &&
                a.r.top < b.r.bottom - 0.5 &&
                b.r.top < a.r.bottom - 0.5
              )
                out.push(`${a.name} overlaps ${b.name}`);
          // The back button and the title, too: nothing in the header draws over its neighbour.
          const parts = ['.back-btn', '.header-title', '.header-actions'].map((q) =>
            document.querySelector(`.list-header ${q}`)!.getBoundingClientRect(),
          );
          for (const [i, a] of parts.entries())
            for (const b of parts.slice(i + 1))
              if (
                a.left < b.right - 0.5 &&
                b.left < a.right - 0.5 &&
                a.top < b.bottom - 0.5 &&
                b.top < a.bottom - 0.5
              )
                out.push(`header parts ${i} and ${i + 1} overlap`);
          return out;
        },
        { names: NAMES, want },
      );
      for (const f of found) problems.push(`${width}px ${scale * 100}%: ${f}`);
    }
  }
  expect(problems).toEqual([]);
});

test('empty state: its two buttons are control buttons and fit from 320 to 1920 px', async ({
  page,
  context,
}, info) => {
  await page.route('**/api/decks', (r) => r.fulfill({ json: [] }));
  await openRoute(page, context, { ...route, ready: '.empty-state' });
  const { hasTouch } = info.project.use;
  const height = page.viewportSize()!.height;
  const empty = page.locator('.empty-state');
  const create = empty.getByRole('button', { name: 'New Deck' });
  const build = empty.getByRole('link', { name: 'Or build one with AI' });
  const problems: string[] = [];
  for (const scale of [1, 2]) {
    await setLook(page, { font: DEJAVU_200.font, scale });
    for (let width = 320; width <= 1920; width += 160) {
      await resize(page, { width, height });
      await settle(page);
      const want = wantHeight(hasTouch, width);
      const at = `${width}px ${scale * 100}%`;
      const [c, b] = [await create.evaluate(readControl), await build.evaluate(readControl)];
      for (const [name, read] of [
        ['New Deck', c],
        ['Or build one with AI', b],
      ] as const) {
        if (Math.abs(read.height - want) > 0.5)
          problems.push(`${at}: ${name} is ${read.height} tall`);
        if (read.transform !== 'none') problems.push(`${at}: ${name} is uppercase`);
        if (read.clipped) problems.push(`${at}: ${name} label clipped`);
      }
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      if (sideways) problems.push(`${at}: page scrolls sideways`);
      // Still an empty state: the title and the line under it are on screen above the buttons.
      const [title, sub, first] = await Promise.all([
        empty.locator('.empty-title').boundingBox(),
        empty.locator('.empty-sub').boundingBox(),
        create.boundingBox(),
      ]);
      if (!title || !sub || !first || !(title.y < sub.y && sub.y < first.y))
        problems.push(`${at}: title, line, button are not in order`);
    }
  }
  expect(problems).toEqual([]);
});

/** CAPTURE_DIR, when set, saves the page header at 320, 375, 640, 720, 800 and 1280 px, 100% and 200% text, in DejaVu. */
test('capture the header', async ({ page, context }, info) => {
  const dir = process.env['CAPTURE_DIR'];
  test.skip(!dir, 'only when CAPTURE_DIR is set');
  await openRoute(page, context, route);
  for (const width of [320, 375, 640, 720, 800, 1280])
    for (const scale of [1, 2]) {
      await resize(page, { width, height: 800 });
      await setLook(page, { font: DEJAVU_200.font, scale });
      await settle(page);
      await page.screenshot({
        path: `${dir}/${info.project.name}-header-${width}-${scale * 100}pct.png`,
      });
    }
});
