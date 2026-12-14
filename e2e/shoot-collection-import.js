// Drives the collection CSV import sheet (MtgEngine#116) end to end and photographs every step:
// choose, preview of each source's sample export, the printing picker, a fixed not-found row,
// the result, and Undo — at 375 x 667 (also at 160 % text) and 1280 x 800.
//
//   BASE_URL=http://localhost:4200 node shoot-collection-import.js
//
// It signs in as E2E_USERNAME / E2E_PASSWORD (or registers that account), makes a fresh
// collection per run, and deletes it at the end. The sample files are the API's test fixtures
// (COLLECTION_IMPORT_FIXTURES, default: the sibling MtgEngine checkout). Writes
// screenshots/<device>/import-<step>.png and screenshots/collection-import.json, which records
// for each step the overflow check and every control under the 44 px target.
const fs = require('fs');
const path = require('path');
const { By, until } = require('selenium-webdriver');
const { buildDriver } = require('./helpers/driver');
const { api, signIn, sleep } = require('./helpers/app-driver');
const { baseUrl, username, password } = require('./config');
const devices = require('./devices');

const FIXTURES =
  process.env.COLLECTION_IMPORT_FIXTURES ||
  path.join(__dirname, '../../MtgEngine/tests/MtgEngine.Api.Tests/Fixtures/collection-import');
const OUT = path.join(__dirname, 'screenshots');
const SOURCES = ['manabox', 'moxfield', 'archidekt', 'tcgplayer'];
const RUNS = [
  { device: devices.find((d) => d.id === 'iphone-se'), id: 'iphone-se', textSize: 100 },
  { device: devices.find((d) => d.id === 'iphone-se'), id: 'iphone-se-160', textSize: 160 },
  {
    device: { id: 'desktop', os: 'desktop', width: 1280, height: 800 },
    id: 'desktop',
    textSize: 100,
  },
];

/** Overflow and small targets inside the sheet, measured where the user sees them. */
const AUDIT = `
  const sheet = document.querySelector('.import-sheet');
  const small = [...(sheet?.querySelectorAll('button, select, input, label.import-file, summary') ?? [])]
    .filter((e) => e.offsetParent && !(e.type === 'file'))
    .map((e) => ({ e, r: e.getBoundingClientRect() }))
    .filter(({ r }) => r.height < 44)
    .map(({ e, r }) => (e.textContent || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 40) + ' ' + Math.round(r.height));
  return {
    overflow: document.documentElement.scrollWidth - innerWidth,
    sheetOverflow: sheet ? sheet.scrollWidth - sheet.clientWidth : null,
    small,
  };`;

async function shoot(d, run, step, report) {
  await sleep(250);
  const file = path.join(OUT, run.id, `import-${step}.png`);
  fs.writeFileSync(file, await d.takeScreenshot(), 'base64');
  report.push({ run: run.id, step, file, ...(await d.executeScript(AUDIT)) });
}

async function click(d, text) {
  const el = await d.wait(
    until.elementLocated(
      By.xpath(`//section[contains(@class,'import-sheet')]//button[normalize-space()='${text}']`),
    ),
    20000,
  );
  await d.executeScript('arguments[0].scrollIntoView({block: "center"})', el);
  await el.click();
}

async function openSheet(d) {
  const button = await d.wait(
    until.elementLocated(
      By.xpath("//app-collection-tools//button[normalize-space()='Import CSV']"),
    ),
    30000,
  );
  await d.executeScript('arguments[0].scrollIntoView({block: "center"})', button);
  await button.click();
  await d.wait(until.elementLocated(By.css('.import-sheet')), 10000);
}

/**
 * Runs a step that calls the import API until it lands. Preview and commit share the import
 * rate limit (5 a minute), which this sweep passes on purpose: the refusal is photographed once
 * per run, then the step waits out the minute and goes again.
 */
async function allowed(d, run, report, act, doneCss) {
  for (let attempt = 1; ; attempt++) {
    await act();
    const settled = await d.wait(async () => {
      if ((await d.findElements(By.css(doneCss))).length) return 'done';
      if ((await d.findElements(By.css('.import-error'))).length) return 'error';
      return false;
    }, 30000);
    if (settled === 'done') return;
    if (attempt === 1 && !report.some((r) => r.run === run.id && r.step === 'rate-limited'))
      await shoot(d, run, 'rate-limited', report);
    if (attempt >= 3) throw new Error('The import step kept failing: ' + doneCss);
    await sleep(61000);
  }
}

async function preview(d, run, report, source) {
  await d
    .findElement(By.css('.import-file input[type=file]'))
    .sendKeys(path.join(FIXTURES, source + '.csv'));
  await allowed(d, run, report, () => click(d, 'Preview import'), '.import-summary');
}

async function main() {
  const player = { username, password };
  if (!player.username || !player.password) throw new Error('Set E2E_USERNAME and E2E_PASSWORD.');
  const token = await signIn(player);
  const report = [];

  for (const run of RUNS) {
    fs.mkdirSync(path.join(OUT, run.id), { recursive: true });
    const collection = await api(token, 'POST', '/api/collections', {
      name: 'Import check ' + run.id,
    });
    const d = await buildDriver({ device: run.device, dpr: 1 });
    try {
      if (run.device.os === 'desktop')
        await d
          .manage()
          .window()
          .setRect({ width: 1280, height: 800 + 120 });
      await d.get(baseUrl + '/');
      await d.executeScript(
        (t, u, size) => {
          localStorage.setItem('auth_token', t);
          localStorage.setItem('auth_username', u);
          const prefs = JSON.parse(localStorage.getItem('compleat.ui.preferences') || '{}');
          localStorage.setItem(
            'compleat.ui.preferences',
            JSON.stringify({ ...prefs, textSize: size }),
          );
        },
        token,
        player.username,
        run.textSize,
      );
      await d.get(baseUrl + '/collection/' + collection.id);
      // Every document opens with the branded intro, which makes the app inert until it ends.
      await d.wait(until.elementLocated(By.css('app-navbar,.intro-skip')), 15000);
      const skips = await d.findElements(By.css('.intro-skip'));
      if (skips.length) await skips[0].click();
      await d.wait(async () => !(await d.findElements(By.css('.brand-intro'))).length, 12000);

      for (const source of SOURCES) {
        await openSheet(d);
        if (source === SOURCES[0]) await shoot(d, run, 'choose', report);
        await preview(d, run, report, source);
        await shoot(d, run, 'preview-' + source, report);

        if (source === 'moxfield') {
          // The ambiguous Lightning Bolt: open the picker, take the first printing.
          const picker = await d.findElement(By.css('.import-group app-select-menu .asm-btn'));
          await d.executeScript('arguments[0].scrollIntoView({block: "center"})', picker);
          await picker.click();
          await shoot(d, run, 'picker-open', report);
          await (await d.findElement(By.css('.asm-menu .app-menu-item'))).click();
          // The not-found row: rename it to a real card and let the file's set pick the printing.
          await click(d, 'Fix name');
          const field = await d.findElement(By.css('.import-fix input'));
          await field.clear();
          await field.sendKeys('Llanowar Elves');
          await click(d, 'Find card');
          await d.wait(
            until.elementLocated(By.css('.import-fix ~ .import-row-actions app-select-menu')),
            30000,
          );
          await shoot(d, run, 'fixed', report);
        }

        // Found again on every attempt: the footer re-renders when an error appears in it.
        const importButton = () =>
          d.findElement(
            By.xpath(
              "//footer[contains(@class,'import-actions')]//button[starts-with(normalize-space(),'Import ')]",
            ),
          );
        await allowed(d, run, report, async () => (await importButton()).click(), '.import-result');
        await shoot(d, run, 'result-' + source, report);

        if (source === 'tcgplayer') {
          await click(d, 'Undo import');
          await d.wait(
            until.elementLocated(By.xpath("//p[contains(., 'The import was undone.')]")),
            30000,
          );
          await shoot(d, run, 'undone', report);
        }
        await click(d, 'Done');
        await d.wait(
          async () => (await d.findElements(By.css('.import-sheet'))).length === 0,
          10000,
        );
      }
      await shoot(d, run, 'collection-after', report);
    } finally {
      await d.quit();
      await api(token, 'DELETE', '/api/collections/' + collection.id).catch(() => {});
    }
  }

  fs.writeFileSync(path.join(OUT, 'collection-import.json'), JSON.stringify(report, null, 2));
  const problems = report.filter((r) => r.overflow > 0 || r.sheetOverflow > 0 || r.small.length);
  console.log(`collection-import: ${report.length} captures, ${problems.length} with findings`);
  for (const p of problems)
    console.log(
      ' ',
      p.run,
      p.step,
      JSON.stringify({ overflow: p.overflow, sheet: p.sheetOverflow, small: p.small }),
    );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
