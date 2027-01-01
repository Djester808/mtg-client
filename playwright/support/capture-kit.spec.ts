import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { ROUTES } from '../routes';
import {
  capture,
  ctlHeight,
  DIALOG_NAMES,
  expect,
  faintInks,
  findContrast,
  findCutText,
  findHorizontalScroll,
  findInteractions,
  findOverlappingText,
  findSmallText,
  findTextLayout,
  fonts,
  LIFE_TABLE,
  noClippedControls,
  noCutText,
  noHorizontalScroll,
  noOverlappingText,
  noSmallText,
  openEveryDialog,
  openRoute,
  openScreen,
  readInk,
  resize,
  seedTable,
  settle,
  sweep,
  test,
  textScale,
  tokenDump,
  WORST_CASE,
  type DialogName,
  type SweepStep,
} from './kit';

// The capture kit's own checks (MtgEngine#596). Each helper is run against a page whose answer
// is known, so a helper that stops doing its job fails here before it passes a broken screen.

const home = ROUTES.find((r) => r.id === 'home')!;

/** The used font family of an element set in a token, quotes dropped. */
const drawnIn = (page: Page, token: string) =>
  page.evaluate((t) => {
    const probe = document.createElement('span');
    probe.style.fontFamily = `var(${t})`;
    document.body.append(probe);
    const used = getComputedStyle(probe).fontFamily.replace(/["']/g, '');
    probe.remove();
    return used;
  }, token);

test.describe('helpers', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'se-375', 'the helpers do not depend on the device');
  });

  test('12 px is inclusive for drawn text, generated labels, fields and scaled chart labels', async ({
    page,
  }) => {
    await page.setContent(`<style>
      main {font-size:11px} input, textarea {font-size:11px}
      input::placeholder {font-size:10px}
      b::before {content:"start"} b::after {content:"end"}
    </style><main>
      <span>Small</span><b></b><input value="Value"><input placeholder="Find">
      <textarea>Note</textarea><input type="checkbox">
      <svg width="100" height="50" viewBox="0 0 200 100">
        <text y="30" font-size="22">Tick</text><text y="70" font-size="24">Fine</text>
      </svg>
      <i style="font-size:12px">Fine</i><i data-may-be-small>Allowed</i>
      <div data-may-be-small><span>Inside</span></div>
      <i hidden>Hidden</i><i style="opacity:0">Clear</i>
      <div style="width:1px;height:1px;overflow:hidden">Reader</div>
      <div class="skip">Skip</div>
    </main>`);
    expect(await findSmallText(page, 'main', ['.skip'])).toEqual([
      'span "Small"\t11 px',
      'b::before "start"\t11 px',
      'b::after "end"\t11 px',
      'input "Value"\t11 px',
      'input::placeholder "Find"\t10 px',
      'textarea "Note"\t11 px',
      'text "Tick"\t11 px',
    ]);
    await expect(noSmallText(page, 'main', { where: 'chart' })).rejects.toThrow(/small text chart/);
    await page.setContent(
      '<main style="font-size:12px">Fine<i class="skip" style="font-size:11px">Skip</i></main>',
    );
    await noSmallText(page, 'main', { skip: ['.skip'] });
  });

  test('ink measures drawn fields but skips slider values and other non-text inputs', async ({
    page,
  }) => {
    await page.setContent(`<main>
      <input type="range" value="100"><input type="checkbox"><input type="radio">
      <input type="color"><input type="image" value="Image"><input type="file" placeholder="File">
      <input type="number" value="42"><input placeholder="Search">
    </main>`);
    const { inks } = await readInk(page, 'main');
    expect(inks.map(({ what, text }) => [what, text])).toEqual([
      ['text input', '42'],
      ['text input::placeholder', 'Search'],
    ]);
  });

  test('an empty screen cannot borrow measured text or exercised controls from the navbar', async ({
    page,
  }) => {
    await page.setContent(
      '<a class="skip-link" href="#main">Skip</a><app-navbar><button>Menu</button></app-navbar><main id="main"></main>',
    );
    const contrast = (minText = 1) => findContrast(page, 'body', { minText });
    const interactions = (minControls = 1) =>
      findInteractions(page, 'body', undefined, [], { minControls });
    await expect.soft(contrast()).rejects.toThrow('Measured text count 0, expected at least 1');
    await expect.soft(interactions()).rejects.toThrow('Exercised 0 controls, expected at least 1');
    await page.locator('main').evaluate((el) => (el.innerHTML = '<button>Local</button>'));
    await expect(contrast(2)).rejects.toThrow('Measured text count 1, expected at least 2');
    await expect(interactions(2)).rejects.toThrow('Exercised 1 controls, expected at least 2');
    expect(await contrast()).toEqual([]);
    expect((await interactions()).scrollbar).toEqual([]);
  });

  test('finders name the exact faint, cut and overlapping labels and the sideways box', async ({
    page,
  }) => {
    await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1">
      <style>body{margin:0;background:white;font:16px/1 sans-serif}
      .bad .grey{color:#949494}.bad .name{overflow:hidden;width:10px;white-space:nowrap}
      .bad .pair{display:grid}.bad .pair span{grid-area:1/1}
      .rail{width:100px;overflow:auto}.bad .wide{width:120px}</style>
      <main class="bad"><div class="grey">Grey</div><div class="name">Long name</div>
      <div class="pair"><span>First</span><span>Second</span></div>
      <div class="rail"><div class="wide">X</div></div></main>`);
    expect(await findContrast(page, 'main')).toEqual([
      'text div.grey "Grey"\t3.03:1 (needs 4.5) text div.grey "Grey" 16 px',
    ]);
    expect(await findCutText(page, 'main')).toEqual([
      expect.stringMatching(
        /^div\.name "Long name" cut by div\.name\t"Long name" cut by name content \d+ > box 10$/,
      ),
    ]);
    expect(await findOverlappingText(page, 'main')).toEqual([
      expect.stringMatching(
        /^span "First" overlaps span "Second"\t"First" overlaps "Second" by \d+ x \d+$/,
      ),
    ]);
    expect(await findHorizontalScroll(page, 'main')).toEqual(['div.rail\t20 px sideways']);
    expect(await findTextLayout(page, 'main')).toEqual({
      cut: await findCutText(page, 'main'),
      overlap: await findOverlappingText(page, 'main'),
    });
    expect(await findHorizontalScroll(page, 'main', ['.rail'])).toEqual([]);
    await page.locator('main').evaluate((el) => el.classList.remove('bad'));
    expect(await findContrast(page, 'main')).toEqual([]);
    expect(await findCutText(page, 'main')).toEqual([]);
    expect(await findOverlappingText(page, 'main')).toEqual([]);
    expect(await findHorizontalScroll(page, 'main')).toEqual([]);
  });

  test('contrast reports unread artwork, measures specified white art and skips disabled controls', async ({
    page,
  }) => {
    await page.setContent(`<style>main {font:16px/1 sans-serif;background:black;color:white}
      .cover {background-image:url(data:image/gif;base64,R0lGODlhAQABAAAAACw=)}</style>
      <main><div class="cover">Badge</div>
      <button disabled style="background:white;color:white">Disabled</button>
      <button aria-disabled="true" style="background:white;color:white"><span>Disabled too</span></button></main>`);
    expect(await findContrast(page, 'main')).toEqual(['text div.cover "Badge"\tunread']);
    expect(
      await findContrast(page, 'main', {
        pictures: [{ host: '.cover', layer: ':scope', grey: 255 }],
      }),
    ).toEqual(['text div.cover "Badge"\t1.00:1 (needs 4.5) text div.cover "Badge" 16 px']);
  });

  test('hover, focus and toggling catch even a sibling scroller and ignore transient paint', async ({
    page,
  }) => {
    await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1">
      <style>.box{width:80px;height:30px;overflow:auto}
      button:is(:hover,:focus){color:red}
      .bad button:hover + .box div{width:100px;height:1px}
      .bad button:focus + .box div{height:50px}
      main:not(.bad) [aria-expanded=true] span::after{background:black}
      span::after{content:"!"}</style>
      <main class="bad"><button aria-expanded="false" onclick="this.ariaExpanded=String(this.ariaExpanded!=='true')"><span>Insights</span></button><div class="box"><div></div></div></main>`);
    expect(await findInteractions(page, 'main')).toEqual({
      scrollbar: [
        'button "Insights" hover div.box\t80x30 (-) -> 100x30 (x)',
        'button "Insights" focus div.box\t80x30 (-) -> 80x50 (y)',
      ],
      samestate: ['button "Insights"\taria-expanded false -> true, identical paint'],
      cut: [],
    });
    await expect(page.locator('button')).toHaveAttribute('aria-expanded', 'false');
    await page.locator('main').evaluate((el) => el.classList.remove('bad'));
    expect(await findInteractions(page, 'main')).toEqual({ scrollbar: [], samestate: [], cut: [] });
  });

  test('Insights open must differ from closed hover even when it differs from idle', async ({
    page,
  }) => {
    await page.setContent(`<style>button:hover, [aria-expanded=true]{background:red}</style>
      <main><button class="insights-btn" aria-expanded="false"
        onclick="this.ariaExpanded=String(this.ariaExpanded!=='true')">Insights</button>
      <div class="collection-insights">Panel</div></main>`);
    expect((await findInteractions(page, 'main')).samestate).toEqual([
      'button.insights-btn "Insights"\taria-expanded false -> true, open looks identical to closed hover',
    ]);
  });

  test('only inline disclosures may add vertical scroll on open and neither may add horizontal scroll', async ({
    page,
  }) => {
    await page.setContent(`<style>
      .detail-shell, app-card-search-panel{display:block;width:200px;height:80px;overflow:auto}
      [aria-expanded=true]{background:red}
      button + div{height:1px}
      [aria-expanded=true] + div{height:120px}
      .wide [aria-expanded=true] + div{width:240px}
      button{display:block;height:30px}
    </style><main>
      <div class="detail-shell"><button class="insights-btn">Insights</button><div class="collection-insights"></div></div>
      <app-card-search-panel class="is-open"><button class="fx-toggle is-collapsed">Filters</button><div></div></app-card-search-panel>
      <div class="detail-shell"><button class="collection-select">Select</button><div></div></div>
      <div class="detail-shell"><button class="fx-toggle">Other</button><div></div></div>
    </main>`);
    await page.locator('button').evaluateAll((buttons) => {
      for (const button of buttons) {
        button.ariaExpanded = 'false';
        button.addEventListener(
          'click',
          () => (button.ariaExpanded = String(button.ariaExpanded !== 'true')),
        );
      }
    });
    const scrollbars = async () => (await findInteractions(page, 'main')).scrollbar;
    expect(await scrollbars()).toEqual([
      'button.collection-select "Select" open div.detail-shell\t200x80 (-) -> 200x150 (y)',
      'button.fx-toggle "Other" open div.detail-shell\t200x80 (-) -> 200x150 (y)',
    ]);
    await page.locator('main').evaluate((el) => el.classList.add('wide'));
    expect(await scrollbars()).toEqual([
      'button.insights-btn "Insights" open div.detail-shell\t200x80 (-) -> 240x150 (xy)',
      'button.fx-toggle.is-collapsed "Filters" open app-card-search-panel.is-open\t200x80 (-) -> 240x150 (xy)',
      'button.collection-select "Select" open div.detail-shell\t200x80 (-) -> 240x150 (xy)',
      'button.fx-toggle "Other" open div.detail-shell\t200x80 (-) -> 240x150 (xy)',
    ]);
  });

  test('skipping shared triggers still measures their scrollers for local controls', async ({
    page,
  }) => {
    await page.setContent(`<style>nav{overflow:auto;width:120px;height:40px}
      main:has(button:hover) + nav div{width:160px;height:1px}</style>
      <main><button>Local</button></main><nav><button aria-expanded="false">Shared</button><div></div></nav>`);
    expect(await findInteractions(page, 'body', undefined, [], { skipControls: 'nav' })).toEqual({
      scrollbar: ['button "Local" hover nav\t120x40 (-) -> 160x40 (x)'],
      samestate: [],
      cut: [],
    });
  });

  test('painted labels exclude icon fonts and transparent text over a visible label', async ({
    page,
  }) => {
    await page.setContent(`<style>i::before{content:"\\f123";font-size:10px}
      div{display:grid}span{grid-area:1/1}</style>
      <main><i class="bi"></i><div><span>Here</span><span style="opacity:0">Gone</span></div></main>`);
    expect(await findSmallText(page, 'main')).toEqual([]);
    expect(await findOverlappingText(page, 'main')).toEqual([]);
  });

  test('dialog launchers without a toggle state still check the surface but do not need pressed paint', async ({
    page,
  }) => {
    await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1">
      <main><button aria-haspopup="dialog" onclick="document.querySelector('dialog').showModal()">Import</button>
      <dialog style="position:fixed;inset:60px auto auto -8px;margin:0;border:none;padding:0;width:90px;height:40px"></dialog></main>`);
    expect(await findInteractions(page, 'main')).toEqual({
      scrollbar: [],
      samestate: [],
      cut: ['button "Import" open dialog "" cut by viewport\t-8,60,82,100'],
    });
  });

  test('a popup is measured even outside its trigger scope, without submitting, deleting or navigating', async ({
    page,
  }) => {
    await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1">
      <style>[aria-pressed=true] {background:red} aside {position:fixed;left:-10px;top:80px;width:30px;height:20px}</style>
      <main>
        <a href="#away" aria-expanded="false">Link</a>
        <form><button aria-expanded="false">Submit</button></form>
        <button aria-expanded="false" onclick="this.remove()">Delete</button>
        <button type="button" aria-pressed="false" onclick="this.ariaPressed=String(this.ariaPressed!=='true');document.querySelector('aside').hidden=this.ariaPressed!=='true'">Open</button>
      </main><aside hidden></aside>`);
    expect(await findInteractions(page, 'main')).toEqual({
      scrollbar: [],
      samestate: [],
      cut: ['button "Open" open aside "" cut by viewport\t-10,80,20,100'],
    });
    await expect(page.locator('aside')).toBeHidden();
    await expect(page.locator('button')).toHaveCount(3);
  });

  test('fonts draws both tokens in DejaVu Sans, and still does after the page loads again', async ({
    page,
    context,
  }) => {
    await fonts(page, 'dejavu');
    await openRoute(page, context, home);
    for (const token of ['--font-body', '--font-display'])
      expect(await drawnIn(page, token), token).toBe('DejaVu Sans');
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain(
      'DejaVu Sans',
    );
  });

  test('fonts back to system takes the DejaVu override off, and keeps it off after a reload', async ({
    page,
    context,
  }) => {
    await fonts(page, 'dejavu');
    await openRoute(page, context, home);
    await fonts(page, 'system');
    const app = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
    for (const token of ['--font-body', '--font-display'])
      expect(await drawnIn(page, token), token).toBe(app);
    await page.reload();
    expect(await drawnIn(page, '--font-display'), 'after a reload').toBe(app);
  });

  test('textScale writes the reader setting the way the app does, and takes it back', async ({
    page,
    context,
  }) => {
    await openRoute(page, context, home);
    const read = () =>
      page.evaluate(() => ({
        body: getComputedStyle(document.body).fontSize,
        large: document.documentElement.hasAttribute('data-large-text'),
      }));
    const before = await read();
    await textScale(page, 2);
    const doubled = await read();
    expect(parseFloat(doubled.body)).toBeCloseTo(parseFloat(before.body) * 2, 1);
    expect(doubled.large, 'data-large-text at 200%').toBe(true);
    await textScale(page, 1);
    expect(await read()).toEqual({ body: before.body, large: false });
  });

  test('textScale can freeze a transition halfway for overlap measurements', async ({ page }) => {
    await page.setContent(`
      <style>p { font-size: calc(16px * var(--text-scale, 1)); transition: font-size 1s linear; }</style>
      <p>Changing size</p>`);
    const label = page.locator('p');
    await expect(label).toHaveCSS('font-size', '16px');
    await textScale(page, 2, 'midpoint');
    await expect(label).toHaveCSS('font-size', '24px');
    expect(await label.evaluate((el) => el.getAnimations().map((a) => a.playState))).toEqual([
      'paused',
    ]);
  });

  test('settle waits for a slow finite animation and not for an endless one', async ({ page }) => {
    await page.setContent(`
      <div id="once" style="width: 10px; height: 10px"></div>
      <div id="spin" style="width: 10px; height: 10px"></div>`);
    await page.evaluate(() => {
      // Slow but finite, behind a delay: still waited for.
      document.getElementById('once')!.animate({ opacity: [0, 1] }, { duration: 1500, delay: 300 });
      document
        .getElementById('spin')!
        .animate({ opacity: [0, 1] }, { duration: 400, iterations: Infinity });
    });
    await settle(page);
    expect(await page.evaluate(() => document.getAnimations().map((a) => a.playState))).toEqual([
      'running',
    ]);
  });

  test('sweep visits each width inside each text size, at that size', async ({ page }) => {
    // A phone lays a page with no viewport tag out 980 px wide; the app has the tag.
    await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1">');
    await page.setViewportSize({ width: 375, height: 600 });
    const seen: (SweepStep & { inner: number; tall: number; token: string })[] = [];
    await sweep(page, {
      widths: [320, { width: 667, height: 375 }],
      scales: [1, 2],
      each: async (step) => {
        const [inner, tall, token] = await page.evaluate(() => [
          innerWidth,
          innerHeight,
          document.documentElement.style.getPropertyValue('--text-scale'),
        ]);
        seen.push({ ...step, inner: +inner, tall: +tall, token: String(token) });
      },
    });
    expect(seen.map((s) => [s.where, s.inner, s.tall, s.token])).toEqual([
      ['320 x 600 at 100% text', 320, 600, '1'],
      ['667 x 375 at 100% text', 667, 375, '1'],
      ['320 x 600 at 200% text', 320, 600, '2'],
      ['667 x 375 at 200% text', 667, 375, '2'],
    ]);
  });

  test('resize fails, naming the size, when Chromium never answers, and resizes when it does', async ({
    page,
  }) => {
    // The one boundary faked: a browser that takes the resize and never replies (MtgEngine#611).
    const silent = {
      setViewportSize: () => new Promise<void>(() => undefined),
      viewportSize: () => page.viewportSize(),
      evaluate: page.evaluate.bind(page),
    };
    const started = Date.now();
    await expect(resize(silent, { width: 1060, height: 667 }, 200)).rejects.toThrow(
      'resize to 1060 x 667: Chromium did not answer in 200 ms',
    );
    expect(Date.now() - started, 'fails at its deadline, not the test timeout').toBeLessThan(5_000);

    await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1">');
    await resize(page, { width: 412, height: 600 });
    expect(await page.evaluate(() => [innerWidth, innerHeight])).toEqual([412, 600]);
  });

  test('sweep measures only after the page was told of the new size', async ({ page }) => {
    await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1">');
    await page.setViewportSize({ width: 375, height: 600 });
    // A page that sizes a box from its resize listener, like the card window, on a browser that
    // is late with the event: on CI the sweep measured the old box at the new width
    // (MtgEngine#1056). The browser's event is held back and delivered 300 ms later.
    await page.evaluate(() => {
      addEventListener(
        'resize',
        (event) => {
          if (!event.isTrusted) return;
          event.stopImmediatePropagation();
          setTimeout(() => dispatchEvent(new Event('resize')), 300);
        },
        true,
      );
      const box = document.body.appendChild(document.createElement('div'));
      box.id = 'box';
      const size = () => (box.textContent = `${innerWidth} x ${innerHeight}`);
      size();
      addEventListener('resize', size);
    });
    const seen: (string | null)[] = [];
    await sweep(page, {
      // The last step changes the height alone.
      widths: [320, 412, { width: 412, height: 500 }],
      each: async () => void seen.push(await page.locator('#box').textContent()),
    });
    expect(seen).toEqual(['320 x 600', '412 x 600', '412 x 500']);
  });

  test('resize fails, naming both sizes, when the page does not get the new size', async ({
    page,
  }) => {
    await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1">');
    await page.setViewportSize({ width: 375, height: 600 });
    // The one boundary faked: a browser that answers the resize, sends an event, such as a late
    // one of an earlier resize, and leaves the page at its old size.
    const ignored = {
      setViewportSize: () => page.evaluate(() => void dispatchEvent(new Event('resize'))),
      viewportSize: () => page.viewportSize(),
      evaluate: page.evaluate.bind(page),
    };
    await expect(resize(ignored, { width: 412, height: 500 }, 300)).rejects.toThrow(
      'resize to 412 x 500: no resize event in 300 ms; the page is 375 x 600',
    );
    // The size the page already has sends no event, so there is none to wait for.
    await resize(page, { width: 375, height: 600 }, 2_000);

    // A phone lays a page with wide content out wider than the screen: that is not a failure.
    await page.evaluate(() => (document.body.innerHTML = '<div style="width: 900px">wide</div>'));
    await resize(page, { width: 320, height: 500 }, 2_000);
    expect(await page.evaluate(() => [screen.width, innerWidth > 320])).toEqual([320, true]);
  });

  /** Holds the browser's own resize event back from the page, and runs `then` in its place. */
  const holdResize = (page: Page, then: 'redeliver' | 'reload') =>
    page.evaluate((then) => {
      addEventListener(
        'resize',
        (event) => {
          if (!event.isTrusted) return;
          event.stopImmediatePropagation();
          if (then === 'reload') setTimeout(() => location.reload(), 100);
          else setTimeout(() => dispatchEvent(new Event('resize')), 300);
        },
        true,
      );
    }, then);

  test('resize tells the page when the size was already set directly', async ({ page }) => {
    await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1">');
    await page.setViewportSize({ width: 375, height: 600 });
    await holdResize(page, 'redeliver');
    await page.evaluate(() => {
      addEventListener('resize', () => (document.title = String(innerWidth)));
    });
    await page.setViewportSize({ width: 412, height: 600 });
    await resize(page, { width: 412, height: 600 });
    expect(await page.title()).toBe('412');
  });

  test('resize outlives a reload of the page', async ({ page }) => {
    await page.goto('about:blank');
    await page.setViewportSize({ width: 375, height: 600 });
    await holdResize(page, 'reload');
    await resize(page, { width: 412, height: 600 });
    expect(await page.evaluate(() => screen.width)).toBe(412);
  });

  test('resize keeps its deadline when the page stops answering', async ({ page }) => {
    test.setTimeout(20_000);
    const never = () => new Promise<never>(() => undefined);
    // The one boundary faked: a page that does not answer an evaluate.
    const stuck = {
      setViewportSize: () => Promise.resolve(),
      viewportSize: () => page.viewportSize(),
      evaluate: never as unknown as Page['evaluate'],
    };
    await expect(resize(stuck, { width: 412, height: 500 }, 200)).rejects.toThrow(
      'resize to 412 x 500: Chromium did not answer in 200 ms',
    );
    let asked = 0;
    const later = {
      ...stuck,
      evaluate: (() => (asked++ ? never() : Promise.resolve())) as unknown as Page['evaluate'],
    };
    await expect(resize(later, { width: 412, height: 500 }, 200)).rejects.toThrow(
      'resize to 412 x 500: no resize event in 200 ms; the page did not answer',
    );
  });

  test('capture writes only when CAPTURE_DIR is set, under the project name', async ({
    page,
  }, info) => {
    await page.setContent('<p>capture</p>');
    const was = process.env['CAPTURE_DIR'];
    try {
      delete process.env['CAPTURE_DIR'];
      expect(await capture(page, 'nothing')).toBeNull();
      process.env['CAPTURE_DIR'] = info.outputPath('captures');
      const path = await capture(page, 'one shot / 375');
      expect(path).toBe(join(info.outputPath('captures'), 'se-375', 'one-shot-375.png'));
      expect(readFileSync(path!).subarray(1, 4).toString(), 'a PNG').toBe('PNG');
    } finally {
      if (was === undefined) delete process.env['CAPTURE_DIR'];
      else process.env['CAPTURE_DIR'] = was;
    }
  });

  test('tokenDump reads the computed type, colour, padding, border and box', async ({
    page,
  }, info) => {
    await page.setContent(`
      <body style="margin: 0">
      <button aria-label="Go" style="all: unset; display: block; box-sizing: border-box;
        width: 100px; height: 44px; margin: 10px 0 0 20px; font: 600 20px/30px monospace;
        letter-spacing: 1px; text-transform: uppercase; padding: 4px 8px 2px 6px;
        color: rgb(1, 2, 3); background: rgb(4, 5, 6); border: 2px solid rgb(7, 8, 9);
        border-radius: 6px">go</button>
      <span style="border-top: 1px dashed rgb(9, 9, 9)">x</span>`);
    const was = process.env['CAPTURE_DIR'];
    process.env['CAPTURE_DIR'] = info.outputPath('captures');
    try {
      const [button, span] = await tokenDump(page.locator('button, span'), 'tokens');
      expect(button).toEqual({
        element: 'button "Go"',
        fontFamily: 'monospace',
        fontSize: '20px',
        fontWeight: '600',
        lineHeight: '30px',
        letterSpacing: '1px',
        textTransform: 'uppercase',
        color: 'rgb(1, 2, 3)',
        background: 'rgb(4, 5, 6)',
        padding: '4px 8px 2px 6px',
        border: '2px solid rgb(7, 8, 9)',
        borderRadius: '6px',
        box: { x: 20, y: 10, width: 100, height: 44 },
      });
      expect(span.border, 'sides listed when they differ').toMatch(/^1px dashed .* \/ 0px none/);
      const file = join(info.outputPath('captures'), 'se-375', 'tokens.json');
      expect(JSON.parse(readFileSync(file, 'utf8'))[0]).toEqual(button);
    } finally {
      if (was === undefined) delete process.env['CAPTURE_DIR'];
      else process.env['CAPTURE_DIR'] = was;
    }
  });

  test('readInk composites each ink over what is behind it, through opacity, gradients, a picture and the segmented thumb, and names what it could not read', async ({
    page,
  }) => {
    // #777 on white is 4.48:1 and #767676 is 4.54:1: the two greys either side of AA.
    const grey = 'color: rgb(119, 119, 119)';
    await page.setContent(`
      <body style="margin: 0; background: #fff; font: 16px/1 sans-serif">
      <main>
        <p id="under" style="${grey}">under</p>
        <p id="passes" style="color: #767676">passes</p>
        <p id="large" style="${grey}; font-size: 24px">large</p>
        <p id="bold" style="${grey}; font: bold 19px/1 sans-serif">bold</p>
        <div style="opacity: 0.5"><p id="faded" style="color: #000">faded</p></div>
        <div style="background: rgba(0, 0, 0, 0.5)"><p id="wash" style="color: #fff">wash</p></div>
        <p id="gradient" style="background: linear-gradient(#000, #fff); color: #000">gradient</p>
        <div class="hero" style="position: relative; background: #000">
          <div class="art" style="position: absolute; inset: 0; opacity: 0.5"></div>
          <p id="hero" style="position: relative; color: #fff">hero</p>
        </div>
        <div role="radiogroup" style="background: #fff">
          <span class="ctl-seg-thumb" style="background: #000"></span>
          <button role="radio" aria-checked="true" id="chosen" style="background: none; color: #fff">chosen</button>
        </div>
        <i class="bi bi-x" id="icon" style="display: block; width: 9px; height: 9px; ${grey}"></i>
        <input id="field" placeholder="find" style="background: #fff" />
        <style>#field::placeholder { color: #fff }</style>
        <p id="photo" style="background: url(data:image/gif;base64,R0lGODlhAQABAAAAACw=)">photo</p>
        <p style="visibility: hidden">hidden</p><p style="opacity: 0">clear</p>
        <p class="skipped" style="color: #fff">skipped</p>
      </main>`);
    const { inks, unread } = await readInk(page, 'main', {
      skip: ['.skipped'],
      pictures: [{ host: '.hero', layer: '.art', grey: 255 }],
    });
    expect(
      inks.map((i) => [i.text || i.what, Math.round(i.ratio * 100) / 100, i.need]),
      'text, contrast, and the contrast it needs',
    ).toEqual([
      ['under', 4.48, 4.5],
      ['passes', 4.54, 4.5],
      ['large', 4.48, 3],
      ['bold', 4.48, 3],
      // Black at half strength on white draws a mid grey; white on a half black wash the same.
      ['faded', 3.98, 4.5],
      ['wash', 3.98, 4.5],
      // Held to the stop it reads worst on: black on black.
      ['gradient', 1, 4.5],
      ['hero', 3.98, 4.5],
      ['chosen', 21, 4.5],
      ['icon i.bi.bi-x', 4.48, 3],
      ['find', 1, 4.5],
    ]);
    expect(unread).toEqual(['text p "photo"']);
    expect(
      faintInks(inks).map((f) => f.match(/"(.*)"/)![1]),
      'worst first',
    ).toEqual(['gradient', 'find', 'faded', 'wash', 'hero', 'under']);
  });

  test('noHorizontalScroll fails a document or shell wider than the screen and passes one that fits', async ({
    page,
  }) => {
    const meta = '<meta name="viewport" content="width=device-width, initial-scale=1">';
    const bare = (width: string) =>
      `${meta}<body style="margin: 0"><div style="width: ${width}">content</div></body>`;
    // The app's shape: the root clips, and the shell's main column is what scrolls.
    const shell = (width: string) =>
      `${meta}<html style="overflow: hidden"><body style="margin: 0; overflow: hidden">
       <main class="app-content" style="overflow: auto"><div style="width: ${width}">x</div></main>`;
    for (const html of [bare, shell]) {
      // Exactly as wide as the screen is the edge that still passes.
      await page.setContent(html('100vw'));
      await noHorizontalScroll(page);
      await page.setContent(html('calc(100vw + 1px)'));
      await expect(noHorizontalScroll(page, 'at 375')).rejects.toThrow(/sideways at 375/);
    }
  });

  test('noClippedControls names a cut label and a box off screen, and skips what it is told to', async ({
    page,
  }) => {
    const cut = 'width: 40px; overflow: hidden; white-space: nowrap';
    await page.setContent(`
      <main>
        <button>Fits<span class="sr-only" style="position:absolute; width:1px; height:1px; overflow:hidden; white-space:nowrap">Full accessible name</span></button>
        <a href="#" style="display: inline-block; ${cut}">A label far too long</a>
        <button style="position: absolute; left: -30px">Off</button>
        <div class="parked"><button style="${cut}">Hidden drawer</button></div>
      </main>`);
    const failure = await noClippedControls(page, 'main', { skip: ['.parked'] }).then(
      () => 'passed',
      (e: Error) => e.message,
    );
    expect(failure).toMatch(
      /far too long\W+ itself content \d+ > box 40[\s\S]*Off\W+ box -30\.\.4 /,
    );
    expect(failure, 'a skipped control is not measured').not.toContain('Hidden drawer');
    expect(failure, 'a control that fits is not listed').not.toContain('Fits');
    await page.setContent('<main><button>Fits</button></main>');
    await noClippedControls(page, 'main');
  });

  test('noCutText names a clamped paragraph and allows only a marked preview', async ({ page }) => {
    await page.setContent(`
      <main>
        <style>p { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
          overflow: hidden; line-height: 24px; }</style>
        <p class="summary">First<br>Second<br>Hidden ending</p>
        <!-- may-truncate: The full description opens from the preview. -->
        <p data-may-truncate>Preview<br>Second<br>More details</p>
      </main>`);
    await expect(noCutText(page, 'main')).rejects.toThrow(/Hidden ending\W+ cut by p.summary/);
    await page.locator('.summary').evaluate((el) => el.remove());
    await noCutText(page, 'main');
  });

  test('noCutText distinguishes vertical clipping from scrollable lines', async ({ page }) => {
    for (const overflow of ['auto', 'scroll', 'hidden', 'clip']) {
      await page.setContent(`
        <main>
          <div style="height: 24px; line-height: 24px; overflow-y: ${overflow}">
            <span style="position: relative; top: -24px">Above</span><br>Below
          </div>
        </main>`);
      if (overflow === 'auto' || overflow === 'scroll') {
        await noCutText(page, 'main');
      } else {
        await expect(noCutText(page, 'main')).rejects.toThrow(/Above\W+ cut by div/);
        await expect(noCutText(page, 'main')).rejects.toThrow(/Below\W+ cut by div/);
      }
    }
  });

  test('noCutText names a half-hidden line and passes a tight line box', async ({ page }) => {
    await page.setContent(`
      <main style="font: 16px/24px sans-serif">
        <div style="height: 36px; overflow: hidden">Whole<br>Halved</div>
        <p style="line-height: 1; overflow: hidden">Tight gypsy</p>
      </main>`);
    expect(await findCutText(page, 'main')).toEqual([
      expect.stringMatching(/Halved\W+ cut by div/),
    ]);
  });

  test('noCutText names a long word a marked clamp cuts at its side', async ({ page }) => {
    await page.setContent(`<main style="font: 16px/24px sans-serif">
      <p data-may-truncate style="display: -webkit-box; -webkit-box-orient: vertical;
        -webkit-line-clamp: 2; overflow: hidden; width: 80px">Unbrokenunbrokenunbroken</p></main>`);
    expect(await findCutText(page, 'main')).toEqual([expect.stringMatching(/cut by p\t/)]);
    await page.locator('p').evaluate((el) => (el.textContent = 'one two three four five six '));
    expect(await findCutText(page, 'main')).toEqual([]);
  });

  for (const [name, scale, style, text, cut] of [
    ['passes two whole lines drawn larger', 1.5, 'height: 48px', 'First<br>Second', []],
    ['passes a tight line box drawn smaller', 0.6, 'line-height: 1', 'Tight gypsy', []],
    ['names a hidden line drawn smaller', 0.5, 'height: 24px', 'First<br>Gone', ['Gone']],
  ] as const)
    test(`noCutText ${name} by a CSS scale`, async ({ page }) => {
      await page.setContent(`<main style="font: 16px/24px sans-serif">
        <div style="transform: scale(${scale}); transform-origin: top left; overflow: hidden;
          ${style}">${text}</div></main>`);
      expect(await findCutText(page, 'main')).toEqual(
        cut.map((word) => expect.stringMatching(new RegExp(`${word}\\W+ cut by div`))),
      );
    });

  test('noCutText sees a clamp that is itself the scope', async ({ page }) => {
    await page.setContent(`<p class="s" style="display: -webkit-box; -webkit-box-orient: vertical;
      -webkit-line-clamp: 2; overflow: hidden; font: 16px/24px sans-serif">
      <span>First<br>Second<br>Gone</span></p>`);
    await expect(noCutText(page, '.s')).rejects.toThrow(/Gone\W+ cut by p\.s/);
  });

  test('noCutText excuses only the lines a marked clamp takes away', async ({ page }) => {
    await page.setContent(`<main style="font: 16px/24px sans-serif">
      <p data-may-truncate style="display: -webkit-box; -webkit-box-orient: vertical;
        -webkit-line-clamp: 2; overflow: hidden; max-height: 30px">First<br>Halved<br>Gone</p></main>`);
    expect(await findCutText(page, 'main')).toEqual([expect.stringMatching(/Halved\W+ cut by p/)]);
  });

  for (const [name, height, cut] of [
    ['passes the lines a clamp turned upside down takes away', '', []],
    ['names a line halved in a clamp turned upside down', 'max-height: 30px', ['Halved']],
  ] as const)
    test(`noCutText ${name}`, async ({ page }) => {
      await page.setContent(`<main style="font: 16px/24px sans-serif">
        <p data-may-truncate style="display: -webkit-box; -webkit-box-orient: vertical;
          -webkit-line-clamp: 2; overflow: hidden; transform: rotate(180deg); ${height}">
          First<br>Halved<br>Gone</p></main>`);
      expect(await findCutText(page, 'main')).toEqual(
        cut.map((word) => expect.stringMatching(new RegExp(`${word}\\W+ cut by p`))),
      );
    });

  test('noCutText counts mixed text sizes on one line as one line', async ({ page }) => {
    await page.setContent(`<main style="font: 16px/24px sans-serif">
      <p data-may-truncate style="display: -webkit-box; -webkit-box-orient: vertical;
        -webkit-line-clamp: 2; overflow: hidden; max-height: 44px">
        small <span style="font-size: 40px">Big</span><br>Halved<br>Gone</p></main>`);
    expect((await findCutText(page, 'main')).join()).toContain('"Halved" cut by p');
  });

  test('noCutText passes the page behind a covering panel and still measures the panel', async ({
    page,
  }) => {
    await page.setContent(`<style>main { display: block; height: 30px; overflow-y: hidden;
        font: 16px/24px sans-serif }</style>
      <main class="app-content">
        <app-card-grid-filters class="cgf-covering" style="display: block">In panel<br>Panel cut
        </app-card-grid-filters>
        <p>Page below</p>
      </main>`);
    const cut = (await findCutText(page, 'body')).join();
    expect(cut).toContain('"Panel cut" cut by main.app-content');
    expect(cut).not.toContain('Page below');
    await page.locator('app-card-grid-filters').evaluate((el) => el.removeAttribute('class'));
    expect((await findCutText(page, 'body')).join()).toContain('"Page below" cut by main');
  });

  test('noCutText measures a bordered box from inside its border', async ({ page }) => {
    await page.setContent(`<main style="font: 16px/24px sans-serif">
      <div style="border-top: 20px solid; height: 24px; overflow: hidden">Whole</div></main>`);
    expect(await findCutText(page, 'main')).toEqual([]);
    await page.locator('div').evaluate((el) => {
      el.style.borderTop = '0';
      el.style.borderBottom = '30px solid';
      el.innerHTML = 'Whole<br>Behind';
    });
    expect(await findCutText(page, 'main')).toEqual([
      expect.stringMatching(/Behind\W+ cut by div/),
    ]);
  });

  test('noCutText does not blame an outer box for a line its scroller holds', async ({ page }) => {
    await page.setContent(`<main style="font: 16px/24px sans-serif">
      <div class="outer" style="height: 30px; overflow: hidden">
        <div style="height: 60px; overflow: auto">Shown<br>Halved<br>Lower<br>Scrolled</div>
      </div></main>`);
    const cut = (await findCutText(page, 'main')).join();
    expect(cut).toContain('"Halved" cut by div.outer');
    expect(cut).not.toContain('Scrolled');
  });

  test('noCutText lets a box that clips only downwards run wide', async ({ page }) => {
    await page.setContent(`<main style="font: 16px/24px sans-serif">
      <div style="width: 40px; height: 24px; overflow-y: clip; white-space: nowrap">
        Longunbrokenword</div></main>`);
    expect(await findCutText(page, 'main')).toEqual([]);
  });

  test('noCutText names text past the edge, under an ellipsis and too wide for its field, and passes an ellipsis marked allowed, hidden text, wrapping and textless fields and what it is told to skip', async ({
    page,
  }) => {
    await page.setContent(`
      <main style="width: 200px; overflow: hidden">
        <p>Fits</p>
        <p style="white-space: nowrap">A line much wider than its sheet</p>
        <p style="width: 40px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">Ellipsis cut</p>
        <input style="width: 30px; padding: 0" placeholder="+ focus" />
        <div class="parked"><p style="white-space: nowrap">Parked line much wider than the sheet</p></div>
        <table style="width: 80px; table-layout: fixed"><tr>
          <td data-may-truncate style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">Kodama of the East Tree</td>
        </tr></table>
        <span style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap">Read aloud, never drawn on the sheet</span>
        <input type="checkbox" checked style="width: 8px; padding: 0" />
        <textarea style="width: 40px">Notes that wrap inside their box</textarea>
      </main>`);
    const failure = await noCutText(page, 'main', { skip: ['.parked'] }).then(
      () => 'passed',
      (e: Error) => e.message,
    );
    expect(failure).toMatch(/A line much wider than its she\W+ \d+\.\.\d+ runs past the edge/);
    expect(failure).toMatch(/Ellipsis cut\W+ cut by\s+content \d+ > box 40/);
    // 30 px less the field's two 2 px borders.
    expect(failure).toMatch(/field \W+\+ focus\W+ needs \d+ > room 26/);
    expect(failure, 'a skipped line is not measured').not.toContain('Parked');
    expect(failure, 'a line that fits is not listed').not.toContain('Fits');
    expect(failure, 'an ellipsis the design allows is not listed').not.toContain('Kodama');
    expect(failure, 'visually hidden text is not drawn').not.toContain('Read aloud');
    expect(failure, 'a checkbox draws no text').not.toContain('field "on"');
    expect(failure, 'a textarea wraps its text').not.toContain('Notes that wrap');
    await page.setContent(
      '<main style="width: 200px"><p>Fits</p><input placeholder="ok" /></main>',
    );
    await noCutText(page, 'main');
  });

  test('noCutText names a cut label that carries its whole text as a title, and passes data-may-truncate only on an ellipsis between the text and the box that cuts it', async ({
    page,
  }) => {
    // MtgEngine#687: a tooltip cannot be read on touch, so a title is no excuse for a cut label.
    const cell = 'overflow: hidden; text-overflow: ellipsis; white-space: nowrap';
    await page.setContent(`
      <main style="width: 300px">
        <table style="width: 80px; table-layout: fixed"><tr>
          <td title="Kodama of the East Tree" style="${cell}">Kodama of the East Tree</td>
        </tr></table>
        <span style="display: block; width: 60px; ${cell}" title="Enchantments">Enchantments</span>
        <div style="width: 120px; overflow: hidden">
          <div style="width: 60px; ${cell}"><span data-may-truncate>Inner mark on a name far longer than the whole sheet it sits in</span></div>
        </div>
        <div data-may-truncate><p style="width: 60px; ${cell}">Mark above the clipping box</p></div>
        <p data-may-truncate style="width: 60px; overflow: hidden; white-space: nowrap">Marked but cut with no ellipsis</p>
        <div style="width: 40px; overflow: hidden"><p data-may-truncate style="width: 60px; ${cell}">Marked box wider than its holder</p></div>
      </main>`);
    const failure = await noCutText(page, 'main').then(
      () => 'passed',
      (e: Error) => e.message,
    );
    expect(failure, 'a titled table cell is cut').toMatch(/Kodama of the East Tree\W+ cut by/);
    expect(failure, 'a titled label is cut').toMatch(/Enchantments\W+ cut by/);
    expect(failure, 'a mark above the clipping box does not reach it').toMatch(
      /Mark above the clipping box\W+ cut by/,
    );
    expect(failure, 'a mark passes an ellipsis only').toMatch(
      /Marked but cut with no ellipsi\W+ cut by/,
    );
    expect(failure, 'a marked box that does not fit its holder is cut').toMatch(
      /Marked box wider than its hold\W+ cut by\s+content \d+ > box 40/,
    );
    // Neither the sheet's edge nor the wider box around it counts what the ellipsis hides.
    expect(failure, 'a mark on a box inside the clipping box is allowed').not.toContain(
      'Inner mark',
    );
  });

  test('noOverlappingText names two lines drawn over each other and passes lines that sit apart', async ({
    page,
  }) => {
    const row = (shift: string) => `
      <main style="font: 20px/1 sans-serif">
        <div style="display: flex"><span style="width: 20px; white-space: nowrap">100%</span><span style="margin-left: ${shift}">~31</span></div>
        <p style="margin: 2px 0 0">Below</p>
      </main>`;
    await page.setContent(row('0'));
    await expect(noOverlappingText(page, 'main', { where: 'at 320' })).rejects.toThrow(
      /overlapping text at 320[\s\S]*100%\W+ overlaps \W+~31\W+ by \d+ x 2\d/,
    );
    // Clear of each other across, and the next line only a hair under the first.
    await page.setContent(row('40px'));
    await noOverlappingText(page, 'main');
  });

  test('noOverlappingText leaves out the part of a line a clipping box hides', async ({ page }) => {
    // A name cut by an ellipsis runs on under its neighbour in the DOM, but only the box is drawn.
    const row = (overflow: string) => `
      <main style="font: 20px/1 sans-serif">
        <div style="display: flex"><span style="width: 60px; overflow: ${overflow}; text-overflow: ellipsis; white-space: nowrap">A long name that is cut</span><span>menu</span></div>
      </main>`;
    await page.setContent(row('hidden'));
    await noOverlappingText(page, 'main');
    // Nothing clips: the same text runs under the neighbour and is named.
    await page.setContent(row('visible'));
    await expect(noOverlappingText(page, 'main')).rejects.toThrow(
      /A long name that is cut\W+ overlaps \W+menu/,
    );
    // A second line under the box's bottom edge is hidden too, unless that axis is left visible.
    const below = (overflow: string) => `
      <main style="position: relative; font: 20px/1 sans-serif">
        <div style="width: 300px; height: 20px; ${overflow}">First line<br>Hidden line</div>
        <span style="position: absolute; top: 22px; left: 0">menu</span>
      </main>`;
    await page.setContent(below('overflow: hidden'));
    await noOverlappingText(page, 'main');
    await page.setContent(below('overflow-x: clip; overflow-y: visible'));
    await expect(noOverlappingText(page, 'main')).rejects.toThrow(
      /Hidden line\W+ overlaps \W+menu/,
    );
    // Positioned text is still clipped by the positioned box that holds it.
    await page.setContent(`
      <main style="position: relative; font: 20px/1 sans-serif">
        <div style="position: relative; overflow: hidden; width: 60px; height: 20px">
          <span style="position: absolute; top: 0; left: 0; white-space: nowrap">A long name that is cut</span></div>
        <span style="position: absolute; top: 0; left: 100px">menu</span>
      </main>`);
    await noOverlappingText(page, 'main');
  });

  test('noOverlappingText still names text drawn past a box that does not clip it', async ({
    page,
  }) => {
    const named = /A long name that is cut\W+ overlaps \W+menu/;
    const at = (html: string) =>
      page.setContent(`<main style="position: relative; font: 20px/1 sans-serif">${html}</main>`);
    // The text's own box lets it run on; the clipping parent is wide enough to show it over the menu.
    await at(`<div style="overflow: hidden; width: 300px; display: flex">
        <span style="width: 60px; overflow: visible; white-space: nowrap">A long name that is cut</span><span>menu</span></div>`);
    await expect(noOverlappingText(page, 'main')).rejects.toThrow(named);
    // Positioned out of the clipping box: its containing block is outside it, so nothing is cut.
    for (const position of ['absolute', 'fixed']) {
      await at(`<div style="overflow: hidden; width: 60px; height: 20px">
          <span style="position: ${position}; top: 0; left: 0; white-space: nowrap">A long name that is cut</span></div>
        <span style="position: absolute; top: 0; left: 100px">menu</span>`);
      await expect(noOverlappingText(page, 'main'), position).rejects.toThrow(named);
    }
    // A scaled clipping box clips at its drawn edge, not at its layout width.
    await at(`<div style="overflow: hidden; width: 60px; transform: scale(3); transform-origin: 0 0">
        <span style="font-size: 7px; white-space: nowrap">A long name that is cut</span></div>
      <span style="position: absolute; top: 0; left: 100px">menu</span>`);
    await expect(noOverlappingText(page, 'main')).rejects.toThrow(named);
  });

  test('routeFixtures with worstCase puts long, non-Latin and 0 / 1 / 1234 data on the lists and a double-faced card in the binder', async ({
    page,
    context,
  }) => {
    await openScreen(page, context, 'binders', { worstCase: true });
    const names = page.locator('.collection-card');
    await expect(names).toHaveCount(3);
    for (const name of [WORST_CASE.binderName, WORST_CASE.otherName, 'One'])
      await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
    await openScreen(page, context, 'binder', { worstCase: true });
    await expect(page.locator('app-collection-detail .header-name')).toHaveText(
      WORST_CASE.binderName,
    );
    await expect(page.locator('.card-wrap img[src*="008782d2"]').first()).toBeAttached();
  });

  test('seedTable opens the life counter on its table: seat count, hues, backdrop art, the signed-in seat and the seats that are out', async ({
    page,
    context,
  }) => {
    await seedTable(context, 4, true, { hues: [10, 20, 30, 40], art: [2, 4] });
    await openRoute(page, context, LIFE_TABLE);
    const panels = page.locator('app-player-panel');
    await expect(panels).toHaveCount(4);
    const seats = await panels.evaluateAll((els) =>
      els.map((el) => {
        const panel = el.querySelector<HTMLElement>('.panel')!;
        return {
          hue: panel.style.getPropertyValue('--seat-hue'),
          art: !!el.querySelector('.panel-art'),
          signedIn: !!el.querySelector('.seat-account'),
          out: panel.classList.contains('is-out'),
        };
      }),
    );
    // Rich: seat 1 signed in, seat 2 out on life, seat 3 out on poison, seat 4 plain.
    expect(seats).toEqual([
      { hue: '10', art: false, signedIn: true, out: false },
      { hue: '20', art: true, signedIn: false, out: true },
      { hue: '30', art: false, signedIn: false, out: true },
      { hue: '40', art: true, signedIn: false, out: false },
    ]);
  });

  test('the api fixture and openRoute share one ledger that records an unanswered call', async ({
    page,
    context,
    api,
  }) => {
    expect(await openRoute(page, context, home)).toBe(api);
    await page.evaluate(() => fetch('/api/nothing-answers-this'));
    expect(api.unmatched).toEqual(['GET /api/nothing-answers-this']);
    api.unmatched.length = 0;
  });

  test('an unanswered API call fails the test when it ends', async ({ page, context }) => {
    test.fail(true, 'the api fixture must fail this test at teardown');
    await openRoute(page, context, home);
    await page.evaluate(() => fetch('/api/nothing-answers-this'));
  });
});

// A `goto` to the address the page is on keeps `history.state`, and the app opens a sheet left
// there again (MtgEngine#1203). The kit must start the screen with the sheet closed.
test('a screen opened again does not bring back the sheet left open on it', async ({
  page,
  context,
}, info) => {
  test.skip(!info.project.use.hasTouch, 'only a touch screen gives the panel a history entry');
  const panel = page.locator('.binder-panel');
  const filters = page.locator('.filters-trigger:visible').first();
  await openScreen(page, context, 'binder');
  await filters.click();
  await expect(panel).toBeVisible();

  await openScreen(page, context, 'binder');

  await expect(panel).toBeHidden();
  await filters.click();
  await expect(panel).toBeVisible();
});

// On every project: the answer depends on the pointer, and this is where the app's own `--ctl-h`
// rules (global.scss) meet a real mouse and a real touch screen, on both sides of the breakpoint.
test("ctlHeight is the height the app's --ctl-h draws, either side of the phone breakpoint", async ({
  page,
  context,
}, info) => {
  const touch = info.project.use.hasTouch;
  await openRoute(page, context, home);
  for (const [width, mouse] of [
    [639, 44],
    [640, 36],
  ]) {
    await resize(page, { width, height: 800 });
    const drawn = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.cssText = 'position: fixed; height: var(--ctl-h)';
      document.body.append(probe);
      const { height } = probe.getBoundingClientRect();
      probe.remove();
      return height;
    });
    expect(drawn, `--ctl-h at ${width} px`).toBe(touch ? 44 : mouse);
    expect(ctlHeight(touch, width), `ctlHeight at ${width} px`).toBe(drawn);
  }
});

test('openEveryDialog opens, settles and closes every main dialog and sheet', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'one touch and one mouse');
  const opened: DialogName[] = [];
  await openEveryDialog(page, context, async (name, dialog) => {
    const box = (await dialog.boundingBox())!;
    expect(box.width * box.height, `${name} has a box`).toBeGreaterThan(0);
    const running = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === 'running')
        .map((a) => a.effect?.getComputedTiming().endTime),
    );
    expect(
      running.filter((end) => end !== Infinity),
      `${name} has settled`,
    ).toEqual([]);
    opened.push(name);
  });
  expect(opened).toEqual(DIALOG_NAMES);
});
