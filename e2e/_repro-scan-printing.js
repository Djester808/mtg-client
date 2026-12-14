#!/usr/bin/env node
//
// MtgEngine#123: does a scanned card keep the scanned printing and finish?
//
//   node _repro-scan-printing.js [--device=iphone-se|desktop] [--finish=foil] [--text-scale=1.6]
//                                [--out=dir]
//
// Signs in, creates a fresh collection, opens the scanner with a fake camera and a canned
// identify-card answer (helpers/scan-replay.js: no model call), optionally picks a finish
// in the review, adds the card, then reads the stored row back from the API and prints it.

const fs = require('fs');
const path = require('path');
const { By, until } = require('selenium-webdriver');
const { buildDriver } = require('./helpers/driver');
const { armScanReplay, BOLT_M11: IDENTIFY } = require('./helpers/scan-replay');
const { baseUrl, username, password } = require('./config');
const DEVICES = require('./devices');

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const deviceName = arg('device', 'desktop');
  const finish = arg('finish', null);
  const out = arg('out', path.join(__dirname, 'screenshots', 'scan-printing'));
  fs.mkdirSync(out, { recursive: true });
  const device = deviceName === 'desktop' ? undefined : DEVICES.find((x) => x.id === deviceName);

  const d = await buildDriver({ device });
  try {
    await armScanReplay(d, IDENTIFY);
    await d.get(baseUrl + '/login');
    await sleep(500);
    const skips = await d.findElements(By.css('.intro-skip'));
    if (skips.length) await skips[0].click();
    await d.wait(until.elementLocated(By.id('username')), 15000);
    await d.findElement(By.id('username')).sendKeys(username);
    await d.findElement(By.id('password')).sendKeys(password);
    await d.findElement(By.css('.submit-btn')).click();
    await d.wait(async () => !(await d.getCurrentUrl()).includes('/login'), 15000);

    const api = (method, url, body) =>
      d.executeAsyncScript(
        'const [m,u,b]=[arguments[0],arguments[1],arguments[2]],done=arguments[arguments.length-1];' +
          "fetch(u,{method:m,headers:{'Content-Type':'application/json',Authorization:'Bearer '+(sessionStorage.getItem('auth_token')||localStorage.getItem('auth_token'))},body:b?JSON.stringify(b):undefined})" +
          '.then(r=>r.json()).then(done).catch(e=>done({error:String(e)}))',
        method,
        url,
        body,
      );

    const col = await api('POST', '/api/collections', { name: 'Scan repro ' + Date.now() });
    await d.get(baseUrl + '/collection/' + col.id);
    await sleep(600);
    const intro = await d.findElements(By.css('.intro-skip'));
    if (intro.length) await intro[0].click();
    await d.wait(async () => !(await d.findElements(By.css('.brand-intro'))).length, 12000);
    await d.wait(until.elementLocated(By.css('app-collection-tools')), 15000);
    await d.findElement(By.css('[title="Scan a card with your camera"]')).click();
    await d.wait(until.elementLocated(By.css('.scanner-modal .scan-btn.primary')), 5000).click();
    // The review only exists once the stub has answered, so this also proves the scan ran.
    await d.wait(until.elementLocated(By.css('.printing-thumb.selected')), 30000);
    await sleep(800);
    if (finish) {
      await d.findElement(By.css(`.finish-option input[value="${finish}"]`)).click();
      await sleep(200);
    }
    const textScale = arg('text-scale', null);
    if (textScale) {
      await d.executeScript(
        "document.documentElement.style.setProperty('--text-scale', arguments[0])",
        textScale,
      );
      await sleep(300);
      // Large text pushes the finish row below the fold of the scrolling review body.
      await d.executeScript(
        "document.querySelector('.finish-section').scrollIntoView({ block: 'center' })",
      );
      await sleep(300);
    }
    const tag = `${deviceName}${finish ? '-' + finish : ''}${textScale ? '-x' + textScale : ''}`;
    fs.writeFileSync(path.join(out, `review-${tag}.png`), await d.takeScreenshot(), 'base64');
    const selectedSet = await d.findElement(By.css('.result-set')).getText();
    await d.findElement(By.xpath("//button[contains(., 'Add to Collection')]")).click();
    await sleep(2000);

    const page = await api('POST', `/api/collections/${col.id}/query`, { page: 1, pageSize: 20 });
    const rows = (page.cards || []).map((c) => ({
      scryfallId: c.scryfallId,
      setCode: c.cardDetails && c.cardDetails.setCode,
      collectorNumber: c.cardDetails && c.cardDetails.collectorNumber,
      quantity: c.quantity,
      quantityFoil: c.quantityFoil,
      quantityEtched: c.quantityEtched,
    }));
    fs.writeFileSync(path.join(out, `collection-${tag}.png`), await d.takeScreenshot(), 'base64');
    const hits = await d.executeScript('return window.__scanReplayHits');
    console.log(
      JSON.stringify(
        { device: deviceName, finish, selectedSet, identifyStubHits: hits, rows },
        null,
        2,
      ),
    );
    await api('DELETE', '/api/collections/' + col.id).catch(() => null);
  } finally {
    await d.quit();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
