#!/usr/bin/env node
const clickCollectionArt = require('./helpers/click-collection-art');
//
// Interaction-state capture.
//
//   node shoot-states.js [--devices=iphone-se,pixel-8] [--dpr=1] [--only=id,prefix]
//
// shoot.js only ever sees a route's initial paint. Everything a user actually opens —
// modals, view-mode toggles, scrolled tab strips — is a layout that has never been
// measured at phone width. This drives those states and audits each one.
//
// Writes screenshots/<device>/state-<id>.png and screenshots/states.json.

const fs = require('fs');
const path = require('path');
const { By, until, Key } = require('selenium-webdriver');
const { buildDriver } = require('./helpers/driver');
const { armAiBuildReplay, paceAiBuildReplay } = require('./helpers/ai-build-replay');
const { armScanReplay, BOLT_M11 } = require('./helpers/scan-replay');
const { baseUrl, username, password } = require('./config');
const DEVICES = require('./devices');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Same viewport-relative audit shoot.js uses, minus the root-cause narrowing: inside an
// opened overlay we want everything that sits off-screen, not just the origin.
const AUDIT = `
  const vw = window.innerWidth, vh = window.innerHeight;
  const describe = (el) => {
    const cls = (typeof el.className === 'string' && el.className.trim())
      ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '';
    return el.tagName.toLowerCase() + cls;
  };
  const root = document.querySelector(arguments[0]);
  if (!root) return { missing: true };
  const r = root.getBoundingClientRect();
  const off = [];
  for (const el of root.querySelectorAll('*')) {
    const b = el.getBoundingClientRect();
    if (b.width < 1 || b.height < 1) continue;
    if (b.right > vw + 1 || b.left < -1) off.push({ sel: describe(el), l: Math.round(b.left), r: Math.round(b.right) });
    if (off.length >= 6) break;
  }
  const small = [];
  for (const el of root.querySelectorAll('a,button,input,select,textarea,[role="button"]')) {
    if (el.disabled) continue;
    // Untappable by construction, so not a tap target. pointer-events:none, opacity:0 and
    // visibility:hidden are how a custom file picker hides its <input> behind a styled
    // label — the avatar upload does exactly that at 1x1, which the width<1 guard misses
    // by a pixel and which nobody can tap anyway.
    const cs = getComputedStyle(el);
    if (cs.pointerEvents === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
    // A checkbox or radio wrapped in a label is not the tap target — the label is, and
    // tapping anywhere on it works. Measuring the 13x13 glyph inside a 44px label reports
    // a miss that cannot happen.
    if ((el.type === 'checkbox' || el.type === 'radio') && el.closest('label')) {
      const lb = el.closest('label').getBoundingClientRect();
      if (lb.width >= 44 && lb.height >= 44) continue;
    }
    const b = el.getBoundingClientRect();
    if (b.width < 1 || b.height < 1) continue;
    if (b.width >= 44 && b.height >= 44) continue;
    small.push({ sel: describe(el), w: Math.round(b.width), h: Math.round(b.height) });
  }
  // Vertical overflow only means something for a pinned overlay. A list of 40 posts is
  // taller than the screen by design; a modal taller than the screen has controls you
  // cannot reach, because it does not scroll with the page.
  const pos = getComputedStyle(root).position;
  const pinned = pos === 'fixed' || pos === 'absolute';
  return {
    vw, vh, pinned,
    box: { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
    overflowsX: r.right > vw + 1 || r.left < -1,
    overflowsY: pinned && (r.bottom > vh + 1 || r.top < -1),
    offscreenChildren: off,
    smallTargets: small.length,
    // Distinct kinds — see the note in shoot.js.
    smallSelectors: [...new Set(small.map((s) => s.sel))].length,
    smallSample: small.slice(0, 5),
  };
`;

/**
 * Signs in once per driver, if the app is not already holding a token.
 *
 * Every other state here is a public route. The AI builder is not, and repeating a login
 * for each of its five states would spend most of the run on the login form.
 */
async function skipFeatureIntro(d) { const skips=await d.findElements(By.css('.intro-skip'));if(skips.length)await skips[0].click();await d.wait(async()=>!(await d.findElements(By.css('.brand-intro'))).length,12000); }
async function ensureSignedIn(d) {
  await d.get(baseUrl + '/login');
  await sleep(600);

  // A token that is present is not the same as a token that works. This returned as soon as it
  // found one, so a stale or seeded value was treated as a session — and the first authenticated
  // call of the next state got a 401, the interceptor logged the browser out, and the screen
  // being captured emptied halfway through with nothing on it to say why. That is what had the
  // profile's comment tab failing on every run since it was written.
  const usable = await d.executeAsyncScript(
    [
      'var done = arguments[arguments.length - 1];',
      "var token = localStorage.getItem('auth_token');",
      'if (!token) return done(false);',
      "fetch('/api/profile/me', { headers: { Authorization: 'Bearer ' + token } })",
      '  .then(function (r) { done(r.ok); })',
      '  .catch(function () { done(false); });',
    ].join(''),
  );
  if (usable) return;

  await d.executeScript(
    "localStorage.removeItem('auth_token'); localStorage.removeItem('auth_username');",
  );
  await d.get(baseUrl + '/login');
  await sleep(400);
  await skipFeatureIntro(d);

  await d.wait(until.elementLocated(By.id('username')), 15000);
  await d.findElement(By.id('username')).sendKeys(username);
  await d.findElement(By.id('password')).sendKeys(password);
  await d.findElement(By.css('.submit-btn')).click();
  await d.wait(async () => !(await d.getCurrentUrl()).includes('/login'), 15000);
  await sleep(800);
}

/**
 * Drives the builder to its shortlist, from recorded server output.
 *
 * See helpers/ai-build-replay.js for why this is replayed rather than run: a live journey
 * is three Opus 5 calls and about three minutes, to measure a layout the client decides on
 * its own.
 */
async function toSuggestions(d) {
  await armAiBuildReplay(d);
  await ensureSignedIn(d);
  await d.get(baseUrl + '/deck/build');
  await skipFeatureIntro(d);
  await d.wait(until.elementLocated(By.css('.ab-textarea')), 20000);
  await sleep(900);
  await d.findElement(By.css('.ab-textarea')).sendKeys('wolf tribal');
  await d.executeScript("document.querySelector('.ab-go').click();");
  await d.wait(until.elementLocated(By.css('.ab-cmd')), 20000);
  await sleep(900);
}

/** Shortlist, then build the first commander and wait for the review list. */
async function toReview(d) {
  await toSuggestions(d);
  await d.executeScript("document.querySelector('.ab-cmd .ab-btn-primary').click();");
  await d.wait(until.elementLocated(By.css('.ab-row-btn')), 30000);
  await sleep(1200);
}

/**
 * Deals a fresh life-counter table of `count` seats.
 *
 * The clear-and-reload is the point. The counter keeps its table in localStorage, so a run
 * that captured one state opens the *next* one straight onto that table with no setup form
 * in sight — which is the counter working, and the reason four of these states failed the
 * first time they were driven.
 */
async function dealTable(d, count = 4) {
  await d.get(baseUrl + '/tools/life-counter');
  await d.executeScript(
    // Only the counter's own keys. `localStorage.clear()` also takes `auth_token`, which
    // signs the browser out — and the state after this one then captures a logged-out screen
    // with nothing on it to say why.
    "Object.keys(localStorage).filter((k) => k.startsWith('mtg.life-counter'))" +
      '.forEach((k) => localStorage.removeItem(k));',
  );
  await d.get(baseUrl + '/tools/life-counter');
  await d.wait(until.elementLocated(By.css('.setup')), 20000);
  await sleep(300);

  await d.executeScript(
    `
    const groups = [...document.querySelectorAll('.setup-group')];
    const byText = (group, text) => [...group.querySelectorAll('.pick')]
      .find((b) => b.textContent.trim() === text);
    byText(groups[0], String(arguments[0])).click();
    byText(groups[1], '40').click();
  `,
    count,
  );
  await sleep(200);

  await d.executeScript(`document.querySelector('.setup-actions .primary-btn').click();`);
  await d.wait(until.elementLocated(By.css('.lc-grid')), 10000);
  await sleep(600);
}

/** Deals a table and opens the first seat's sheet on the named tab. */
async function openSeatSheet(d, tab = 'Counters') {
  await dealTable(d, 4);
  await d.executeScript(`document.querySelector('.seat-menu').click();`);
  await d.wait(until.elementLocated(By.css('.sheet')), 10000);
  await d.executeScript(
    `[...document.querySelectorAll('.sheet-tab')]
       .find((b) => b.textContent.trim() === arguments[0]).click();`,
    tab,
  );
  await sleep(600);
}

async function ownedCollectionId(d,needsCards=false){
 const id=process.env.E2E_COLLECTION_ID || await d.executeAsyncScript("const needs=arguments[0],done=arguments[arguments.length-1];fetch('/api/collections',{headers:{Authorization:'Bearer '+(sessionStorage.getItem('auth_token')||localStorage.getItem('auth_token'))}}).then(r=>{if(!r.ok)throw Error('Could not load collections');return r.json()}).then(rows=>done((needs?rows.find(c=>c.cardCount>0):rows[0])?.id || null)).catch(()=>done(null))",needsCards);
 if(!id)throw Error('Collection state needs E2E_COLLECTION_ID or an owned collection with cards.');
 return id;
}
async function toOwnedCollection(d,needsCards=false){
 await ensureSignedIn(d);
 const id=await ownedCollectionId(d,needsCards);
 await d.get(baseUrl+'/collection/'+id);await skipFeatureIntro(d);await d.wait(until.elementLocated(By.css('app-collection-tools')),15000);
}
// The Build toggle's box and state, measured beside every Build capture (MtgEngine#446).
const BUILD_TOGGLE_EXTRA=`const b=document.querySelector('.side-list-header app-build-toggle button');if(!b)return {buildToggle:null};const r=b.getBoundingClientRect();return {buildToggle:{w:Math.round(r.width),h:Math.round(r.height),pressed:b.getAttribute('aria-pressed')}};`;
// Leaves Build after its capture, so the states after it open on the grid or the board.
async function leaveBuild(d){const exit=await d.findElements(By.css('.side-list-header app-build-toggle button'));if(exit.length){await d.executeScript('arguments[0].click()',exit[0]);await sleep(400);}}
// Load-error states: fail the request in Chrome itself (status 0, as offline does), wait for the
// panel, then unblock at once — the panel stays, since nothing refetches, and no later state
// inherits a blocked API.
async function withBlockedUrls(d,urls,fn){
 await d.sendDevToolsCommand('Network.enable',{});await d.sendDevToolsCommand('Network.setBlockedURLs',{urls});
 try{await fn();}finally{await d.sendDevToolsCommand('Network.setBlockedURLs',{urls:[]});}
}
// MtgEngine#1099: a tile shows its whole name, however long. The account's own names are
// short, so the first tile's link is renamed in the page. Nothing is saved.
async function toLongTileName(d, route, link) {
  await ensureSignedIn(d);
  await d.get(baseUrl + route);
  await skipFeatureIntro(d);
  const label = await d.wait(until.elementLocated(By.css(link)), 15000);
  await d.executeScript('arguments[0].textContent = arguments[1]', label, 'Z'.repeat(120));
  await sleep(300);
}
async function trySignIn(d) {
  if (!username || !password) return false;
  try { await ensureSignedIn(d); return true; } catch { return false; }
}
// Answers the account read as an unverified account would, for the window that only it has.
const UNVERIFIED_ACCOUNT = `(()=>{const read=window.fetch;window.fetch=async function(input,init){const response=await read.apply(this,arguments);const url=String(input?.url??input);if(!response.ok||!/\\/api\\/account(\\?|$)/.test(url))return response;const account=await response.clone().json();return new Response(JSON.stringify({...account,emailVerified:false}),{status:response.status,headers:response.headers});};})();`;

const STATES = [
  { id: 'card-prices', label: 'Card prices', root: 'app-card-prices-panel', async drive(d) {
    await STATES.find(state => state.id === 'card-modal').drive(d);
    await d.findElement(By.xpath('//button[normalize-space(.)="Prices"]')).click();
    await d.wait(until.elementLocated(By.css('app-card-prices-panel')), 10000);
  } },
  { id: 'deck-cover-picker', label: 'Deck cover picker', root: 'app-cover-picker-modal', async drive(d) {
    await ensureSignedIn(d);
    const id = process.env.E2E_DECK_ID;
    if (!id) throw new Error('Deck cover capture requires E2E_DECK_ID');
    await d.get(baseUrl + '/deck/' + id);
    await skipFeatureIntro(d);
    const cover = await d.wait(until.elementLocated(By.css('[title="Change cover image"]')), 15000);
    await d.executeScript('arguments[0].click()', cover);
    await d.wait(until.elementLocated(By.css('app-cover-picker-modal')), 10000);
  } },
  { id: 'deck-new-format', label: 'New Deck format choice', root: 'app-deck-list .modal', async drive(d) {
    await ensureSignedIn(d);
    await d.get(baseUrl + '/deck');
    await skipFeatureIntro(d);
    const create = await d.wait(until.elementLocated(By.css('.create-btn')), 15000);
    await d.executeScript('arguments[0].click()', create);
    await d.wait(until.elementLocated(By.css('app-deck-format-picker .asm-btn')), 10000);
  } },

 {id:'explore-directory',label:'Commander directory filters',root:'app-commander-directory',async drive(d){await ensureSignedIn(d);await d.get(baseUrl+'/community/explore');await skipFeatureIntro(d);await d.wait(until.elementLocated(By.xpath('//summary[normalize-space(.)="Browse the full commander directory"]')),20000);await d.findElement(By.xpath('//summary[normalize-space(.)="Browse the full commander directory"]')).click();await d.wait(until.elementLocated(By.css('app-commander-directory .directory-rows a')),60000);}},
 {id:'explore-insights',label:'Detailed community insights',root:'app-explore-insights',async drive(d){await ensureSignedIn(d);const id=await d.executeAsyncScript("const done=arguments[0];fetch('/api/cards/by-name?name=Atraxa%2C%20Praetors%27%20Voice',{headers:{Authorization:'Bearer '+localStorage.getItem('auth_token')}}).then(r=>r.json()).then(c=>done(c.oracleId)).catch(()=>done(null))");if(!id)throw Error('Commander fixture unavailable');await d.get(baseUrl+'/explore/commanders/'+id);await skipFeatureIntro(d);await d.wait(until.elementLocated(By.css('app-explore-insights summary')),60000);await d.findElement(By.css('app-explore-insights summary')).click();}},
 {id:'deck-mana-analysis',label:'Mana analysis panel',root:'app-mana-suggest-panel',async drive(d){await ensureSignedIn(d);await d.get(baseUrl+'/deck/'+process.env.E2E_DECK_ID);await skipFeatureIntro(d);await d.wait(until.elementLocated(By.css('.deck-insights-btn')),15000);await d.findElement(By.css('.deck-insights-btn')).click();await d.wait(until.elementLocated(By.css('app-deck-insights-tabs .insights-tab[data-tab="mana"]')),10000);await d.findElement(By.css('app-deck-insights-tabs .insights-tab[data-tab="mana"]')).click();await d.wait(until.elementLocated(By.css('app-mana-suggest-panel')),10000);}},
 {id:'deck-rules',label:'Deck rules panel',root:'app-deck-status-panel',async drive(d){await ensureSignedIn(d);await d.get(baseUrl+'/deck/'+process.env.E2E_DECK_ID);await skipFeatureIntro(d);await d.wait(until.elementLocated(By.css('.deck-status-btn')),15000);await d.findElement(By.css('.deck-status-btn')).click();await d.wait(until.elementLocated(By.css('app-deck-status-panel .status-check')),10000);}},
 {id:'collection-mutation-toast',label:'Collection update notice',root:'.collection-undo-banner',async drive(d){await toOwnedCollection(d,true);await clickCollectionArt(d, await d.wait(until.elementLocated(By.css('.card-wrap .ct-art')),10000));await d.wait(until.elementLocated(By.css('.modal-title-btn[title="Move this card to another collection"]')),10000);await d.findElement(By.css('.modal-title-btn[title="Move this card to another collection"]')).click();await d.wait(until.elementLocated(By.css('.picker-modal input[maxlength="100"]')),5000);await d.findElement(By.css('.picker-modal input[maxlength="100"]')).sendKeys('Visual capture destination');await d.findElement(By.css('.picker-confirm')).click();await d.wait(until.elementLocated(By.css('.collection-undo-banner button')),10000);await d.findElement(By.css('.collection-undo-banner button')).click();await d.wait(until.elementLocated(By.css('.collection-undo-banner.is-notice')),5000);}},

 {id:'registration-errors',label:'Messages under the sign-up fields',root:'app-field-note',async drive(d){await d.get(baseUrl+'/register');await skipFeatureIntro(d);await d.findElement(By.css('app-register .submit-btn')).click();}},
 {id:'registration-terms',label:'Original terms of use',root:'app-terms-dialog .terms-panel',async drive(d){await d.get(baseUrl+'/register');await skipFeatureIntro(d);await d.findElement(By.css('app-register .terms-link')).click();}},
 {id:'collection-delete-confirm',label:'Delete collection confirmation',root:'app-confirm-dialog .confirm-modal',async drive(d){await ensureSignedIn(d);await d.get(baseUrl+'/collection');await skipFeatureIntro(d);await d.wait(until.elementLocated(By.css('.collection-card .menu-btn')),15000);await d.findElement(By.css('.collection-card .menu-btn')).click();await d.wait(until.elementLocated(By.css('.tile-menu .menu-item-danger')),5000);await d.findElement(By.css('.tile-menu .menu-item-danger')).click();await d.wait(until.elementLocated(By.css('app-confirm-dialog .confirm-modal')),5000);}},
 {id:'deck-delete-confirm',label:'Delete deck confirmation',root:'app-confirm-dialog .confirm-modal',async drive(d){await ensureSignedIn(d);await d.get(baseUrl+'/deck');await skipFeatureIntro(d);await d.wait(until.elementLocated(By.css('.deck-card .menu-btn')),15000);await d.findElement(By.css('.deck-card .menu-btn')).click();await d.wait(until.elementLocated(By.css('.tile-menu .menu-item-danger')),5000);await d.findElement(By.css('.tile-menu .menu-item-danger')).click();await d.wait(until.elementLocated(By.css('app-confirm-dialog .confirm-modal')),5000);}},
 {id:'binder-search',label:'Collection name suggestions',root:'app-binder-search [role=listbox]',async drive(d){await toOwnedCollection(d,true);const card=await d.wait(until.elementLocated(By.css('.card-wrap .card-open')),10000);const name=await card.getAttribute('aria-label');await d.findElement(By.css('app-binder-search input')).sendKeys(name.trim()[0]);await d.wait(until.elementLocated(By.css('app-binder-search [role=option]')),5000);}},
 {id:'collection-filters',label:'Collection filters',root:'.binder-panel:popover-open',async drive(d){await toOwnedCollection(d,true);await d.findElement(By.css('app-collection-filters .filters-trigger')).click();await d.wait(until.elementLocated(By.css('.binder-panel:popover-open')),5000);}},
 {id:'collection-insights',label:'Collection insights',root:'app-collection-insights',async drive(d){
   await toOwnedCollection(d);
   await d.findElement(By.xpath('//app-collection-tools//button[normalize-space(.)="Insights"]')).click();
   await d.wait(until.elementLocated(By.css('app-collection-insights article')),5000);
   const [more]=await d.findElements(By.css('app-collection-insights > section > button[aria-expanded="false"]'));
   if(more)await more.click();
   // The view menu and its Table (app-view-menu, app-insight-table).
   const [view]=await d.findElements(By.css('app-collection-insights app-insight-cards article app-view-menu button'));
   if(view){
     await view.click();
     await d.wait(until.elementLocated(By.css('[role=menu] [role=menuitemradio]:last-child')),5000);
     await d.findElement(By.css('[role=menu] [role=menuitemradio]:last-child')).click();
     const article=await view.findElement(By.xpath('ancestor::article'));
     try {
       await d.wait(async()=> (await article.findElements(By.css('app-insight-table tbody tr'))).length>0,5000);
     } finally {
       await view.click();
       await d.findElement(By.css('[role=menu] [role=menuitemradio]:first-child')).click();
     }
   }
   // Single-answer sections collapse into the summary. Check every remaining breakdown.
   for(const chart of await d.findElements(By.css('app-set-tiles, app-split-bar, app-top-cards, app-movers-list, app-collection-value-chart'))){
     await d.wait(async()=> (await chart.findElements(By.css('.set-tile, .sc-bar-row, .stack [role="img"], li .art, .mover, .range-group [aria-checked="true"]'))).length>0,5000);
     if(!(await chart.isDisplayed()))throw Error('Hidden Insights breakdown');
   }
 }},
 // MtgEngine#85. Selenium's click is a mouse; the tile asks the click which pointer made it,
 // so the tap is a touch PointerEvent dispatched on the art.
 {id:'collection-tile-qty-sheet',label:'Tile quantities after a touch tap',root:'.qty-sheet',async drive(d){await toOwnedCollection(d,true);await d.wait(until.elementLocated(By.css('.card-wrap .ct-art')),10000);await d.executeScript("document.querySelector('.card-wrap .ct-art').dispatchEvent(new PointerEvent('click',{pointerType:'touch',bubbles:true}))");await d.wait(until.elementLocated(By.css('.qty-sheet app-finish-counter button')),5000);await sleep(400);}},
 {id:'collection-view',label:'Collection view',root:'.view-panel:popover-open',async drive(d){await toOwnedCollection(d,true);await d.findElement(By.css('app-collection-view .view-trigger')).click();await d.wait(until.elementLocated(By.css('.view-panel:popover-open')),5000);}},
 {id:'collection-select',label:'Collection selection bar',root:'app-collection-select-bar',async drive(d){await toOwnedCollection(d,true);await d.findElement(By.css('.collection-select')).click();await d.wait(until.elementLocated(By.css('.tile-select')),5000).then(button=>button.click());await d.wait(until.elementLocated(By.css('app-collection-select-bar .select-move-btn:enabled')),5000);}},
 {id:'collection-list-max-zoom',label:'Collection list layout at the top zoom step',root:'.col-groups.is-list',async drive(d){
   await ensureSignedIn(d);
   const id = await ownedCollectionId(d,true);
   // Isolate this fixture from the account. Restore the exact cache before the next state.
   await withBlockedUrls(d,['*/api/preferences*'],async () => {
     const [key,previous] = await d.executeScript(`
       const owner = sessionStorage.getItem('auth_username') ?? localStorage.getItem('auth_username');
       const key = 'pref.display.' + owner.toLowerCase();
       const previous = localStorage.getItem(key);
       localStorage.setItem(key, JSON.stringify({collectionLayout:'list',collectionZoom:2}));
       return [key, previous];
     `);
     try {
       await d.get(baseUrl+'/collection/'+id);
       await skipFeatureIntro(d);
       await d.wait(until.elementLocated(By.css('.col-groups.is-list .card-wrap')),15000);
       await d.findElement(By.css('app-collection-view .view-trigger')).click();
       const size = await d.findElement(By.css('app-collection-view input[type=range]'));
       await d.wait(async () => (await size.getAttribute('value')) === '200',5000);
       await d.actions().sendKeys(Key.ESCAPE).perform();
     } finally {
       await d.executeScript('if (arguments[1] === null) localStorage.removeItem(arguments[0]); else localStorage.setItem(arguments[0], arguments[1]);', key, previous);
     }
   });
 }},
 {id:'collection-partial-move',label:'Move copy quantities',root:'.picker-modal',async drive(d){await toOwnedCollection(d,true);await clickCollectionArt(d, await d.wait(until.elementLocated(By.css('.card-wrap .ct-art')),10000));await d.wait(until.elementLocated(By.css('app-card-modal app-owned-card-badge')),10000);await d.findElement(By.css('.modal-title-btn[title="Move this card to another collection"]')).click();await d.wait(until.elementLocated(By.css('.picker-modal input[type=number]')),5000);}},
 // The card modal's finish counter (MtgEngine#636): owned-finish rows and the add row, under the art.
 {id:'collection-finish-counter',label:'Card finish counter',root:'app-card-modal app-card-actions',async drive(d){
   await toOwnedCollection(d,true);
   await clickCollectionArt(d, await d.wait(until.elementLocated(By.css('.card-wrap .ct-art')),10000));
   await d.wait(until.elementLocated(By.css('app-collection-card-modal')),10000);
   await d.wait(until.elementLocated(By.css('app-card-modal app-finish-counter .fc-row .fc-stepper')),10000);
 }},
 {id:'collection-location',label:'Choose a storage location',root:'.place-overlay [role=dialog]',async drive(d){
   await toOwnedCollection(d,true);
   await clickCollectionArt(d, await d.wait(until.elementLocated(By.css('.card-wrap .ct-art')),10000));
   await d.wait(until.elementLocated(By.xpath("//button[normalize-space(.)='Owned details']")),10000).then(button=>button.click());
   await d.wait(until.elementLocated(By.css('app-location-select .place')),10000).then(button=>button.click());
   await d.wait(until.elementLocated(By.css('.place-overlay [role=option]')),5000);
 }},
 // MtgEngine#440: rename and delete live in this sheet, opened from Owned details.
 {id:'collection-location-manage',label:'Manage storage locations',root:'app-location-manager .lm-overlay [role=dialog]',async drive(d){
   await toOwnedCollection(d,true);
   await clickCollectionArt(d, await d.wait(until.elementLocated(By.css('.card-wrap .ct-art')),10000));
   await d.wait(until.elementLocated(By.xpath("//button[normalize-space(.)='Owned details']")),10000).then(button=>button.click());
   await d.wait(until.elementLocated(By.css('.cm-manage')),10000).then(button=>button.click());
   await d.wait(until.elementLocated(By.css('.lm-overlay .lm-lead')),5000);
 }},
 {id:'collection-art-unavailable',label:'Card names without art',root:'app-tile-art .ct-placeholder',async drive(d){
   await withBlockedUrls(d,['*://cards.scryfall.io/*'],async()=>{
     await toOwnedCollection(d,true);
     await d.wait(until.elementLocated(By.css('app-tile-art .ct-placeholder')),15000);
   });
 }},
 {id:'collection-list-load-error',label:'Collections did not load',root:'app-load-error',async drive(d){await ensureSignedIn(d);await withBlockedUrls(d,['*/api/collections'],async()=>{await d.get(baseUrl+'/collection');await d.wait(until.elementLocated(By.css('app-load-error')),15000);});}},
 {id:'collection-detail-load-error',label:'Collection did not load',root:'app-load-error',async drive(d){await ensureSignedIn(d);const id=await ownedCollectionId(d);await withBlockedUrls(d,['*/api/collections/*/query'],async()=>{await d.get(baseUrl+'/collection/'+id);await d.wait(until.elementLocated(By.css('app-load-error')),15000);});}},
 // MtgEngine#123: the scanner's review, with a fake camera and a canned identify answer
 // (helpers/scan-replay.js), so no vision model call is made. Foil is picked so the finish
 // choice is photographed in its selected state.
 {id:'collection-scan-review',label:'Scanned card review',root:'.scanner-modal',async drive(d){await armScanReplay(d,BOLT_M11);await toOwnedCollection(d);await d.findElement(By.css('[title="Scan a card with your camera"]')).click();await d.wait(until.elementLocated(By.css('.scanner-modal .scan-btn.primary')),5000).click();await d.wait(until.elementLocated(By.css('.printing-thumb.selected')),30000);await d.findElement(By.css('.finish-option input[value="foil"]')).click();await sleep(400);}},
 // MtgEngine#438: the scanner session's "Filing into" location picker, opened over the scanner.
 {id:'collection-scan-filing',label:'Scanner session location picker',root:'.place-overlay',async drive(d){await armScanReplay(d,BOLT_M11);await toOwnedCollection(d);await d.findElement(By.css('[title="Scan a card with your camera"]')).click();await d.wait(until.elementLocated(By.css('.scanner-session button.place')),5000).click();await d.wait(until.elementLocated(By.css('.place-overlay [role=listbox]')),10000);await sleep(400);}},
 {id:'collection-detail-not-found',label:'Collection not found',root:'app-load-error',async drive(d){await ensureSignedIn(d);await d.get(baseUrl+'/collection/00000000-0000-0000-0000-000000000000');await d.wait(until.elementLocated(By.xpath('//app-load-error[contains(., "Collection not found")]')),15000);}},
  {id:'collection-export',label:'Collection value and export',root:'app-collection-tools',async drive(d){await ensureSignedIn(d);const id=process.env.E2E_COLLECTION_ID || await d.executeAsyncScript("const done=arguments[0];fetch('/api/collections',{headers:{Authorization:'Bearer '+localStorage.getItem('auth_token')}}).then(r=>{if(!r.ok)throw Error('Could not load collections');return r.json()}).then(rows=>done(rows[0]?.id || null)).catch(()=>done(null))");if(!id)throw new Error('Collection export capture requires a collection or E2E_COLLECTION_ID.');await d.get(baseUrl+'/collection/'+id);await skipFeatureIntro(d);await d.wait(until.elementLocated(By.css('app-collection-tools')),15000);}},
  { id:'collection-tile-name-long',label:'Collection tile with a long name, whole',root:'.collection-card',async drive(d){await toLongTileName(d,'/collection','.collection-card .col-link');} },
  { id:'deck-tile-name-long',label:'Deck tile with a long name, whole',root:'.deck-card',async drive(d){await toLongTileName(d,'/deck','.deck-card .deck-link');} },
  { id:'settings-accessibility',label:'Settings — accessibility',root:'.settings-page',async drive(d){await d.get(baseUrl+'/settings');await d.wait(until.elementLocated(By.css('.settings-page')),15000);} },
  { id:'deck-insights-wide',label:'Deck Insights, wide',root:'app-panel-width-button',async drive(d){await ensureSignedIn(d);await d.get(baseUrl+'/deck/'+process.env.E2E_DECK_ID);const stats=await d.wait(until.elementLocated(By.css('.deck-insights-btn')),15000);await skipFeatureIntro(d);await stats.click();const wide=await d.wait(until.elementLocated(By.css('app-panel-width-button button')),5000);await wide.click();await d.wait(until.elementLocated(By.css('.side-panel.is-wide')),5000);} },
  { id:'deck-type-pie',label:'Deck rarity breakdown',root:'app-deck-insights',async drive(d){await ensureSignedIn(d);await d.get(baseUrl+'/deck/'+process.env.E2E_DECK_ID);const stats=await d.wait(until.elementLocated(By.css('.deck-insights-btn')),15000);await skipFeatureIntro(d);await d.executeScript('arguments[0].scrollIntoView({block:"center"})',stats);await stats.click();const pie=await d.wait(until.elementLocated(By.css('app-deck-insights [data-section="deckRarity"] app-view-menu button')),5000);await d.executeScript('arguments[0].scrollIntoView({block:"center"})',pie);await pie.click();await d.findElement(By.xpath('//button[@role="menuitemradio" and normalize-space(.)="Donut"]')).click();await d.wait(until.elementLocated(By.css('app-pie-chart')),5000);} },
  // MtgEngine#446/#457: the Build split. The search pane is the main area there, and the
  // side list leaves Build through the shared app-build-toggle. Build follows the account
  // (collection) or the device (deck), so each state leaves Build again in `after`.
  { id:'collection-build',label:'Collection Build — search pane and the Build toggle',root:'app-card-search-panel',
    extra:BUILD_TOGGLE_EXTRA,after:leaveBuild,
    async drive(d){await toOwnedCollection(d,true);await d.findElement(By.css('app-collection-view .view-trigger')).click();await d.wait(until.elementLocated(By.xpath("//*[@role='dialog'][@aria-label='View']//button[normalize-space(.)='Build']")),5000).click();await d.wait(until.elementLocated(By.css('.side-list-header app-build-toggle button')),10000);await sleep(400);} },
  { id:'deck-build',label:'Deck Build — side list and the Build toggle',root:'.side-list-header',
    extra:BUILD_TOGGLE_EXTRA,after:leaveBuild,
    async drive(d){await ensureSignedIn(d);await d.get(baseUrl+'/deck/'+process.env.E2E_DECK_ID);await skipFeatureIntro(d);const entry=await d.wait(until.elementLocated(By.css('app-build-toggle button')),15000);if(await entry.getAttribute('aria-pressed')!=='true')await d.executeScript('arguments[0].click()',entry);await d.wait(until.elementLocated(By.css('.side-list-header app-build-toggle button')),10000);await sleep(400);} },
  { id:'profile-format-menu',label:'Profile format menu',root:'app-select-menu',async drive(d){await ensureSignedIn(d);await d.get(baseUrl+'/account');await d.wait(until.elementLocated(By.css('app-select-menu')),15000);} },
  {
    id: 'nav-drawer',
    label: 'Navigation drawer',
    // The navigation drawer exposes the retained app destinations on phones.
    root: '.mobile-nav',
    extra: `return {
      destinations: [...document.querySelectorAll('.mobile-nav-link')].map((a) =>
        (a.textContent || '').trim(),
      ),
    };`,
    async drive(d) {
      await trySignIn(d);
      await d.get(baseUrl + '/');
      await d.wait(until.elementLocated(By.css('.nav-toggle')), 20000);
      await sleep(600);
      await d.executeScript(`document.querySelector('.nav-toggle').click();`);
      await d.wait(until.elementLocated(By.css('.mobile-nav')), 10000);
      await sleep(700);
    },
  },
  // ---- Life counter ---------------------------------------------------------------------
  //
  // The table is the one layout in the app whose height is divided rather than scrolled, so
  // the audit's usual "taller than the screen is fine" does not apply: at eight seats every
  // panel has to hold a life total, a name and a row of chips inside about 150px, and the
  // only way to know it does is to photograph it.
  //
  // Driven through the UI rather than seeded into storage — the setup form is how a table
  // actually gets dealt, and a state that skipped it would stop covering it.
  {
    id: 'life-counter-8',
    label: 'Life counter — eight players',
    root: '.lc-grid',
    extra: `return {
      panels: document.querySelectorAll('app-player-panel').length,
      flipped: document.querySelectorAll('.panel.is-flipped').length,
      // The number the whole panel is built around. If it has been squeezed under about
      // 26px at eight seats, the layout has stopped working even though nothing overflowed.
      smallestLife: Math.min(...[...document.querySelectorAll('.life')].map(
        (el) => Math.round(parseFloat(getComputedStyle(el).fontSize)))),
    };`,
    async drive(d) {
      await dealTable(d, 8);
    },
  },
  {
    id: 'life-counter-2',
    label: 'Life counter — a duel',
    root: '.lc-grid',
    extra: `return {
      panels: document.querySelectorAll('app-player-panel').length,
      // One column, and the top seat turned to face the player across the table.
      columns: getComputedStyle(document.querySelector('.lc-grid')).gridTemplateColumns.split(' ').length,
      flipped: document.querySelectorAll('.panel.is-flipped').length,
    };`,
    async drive(d) {
      await dealTable(d, 2);
    },
  },
  {
    id: 'life-counter-setup',
    label: 'Life counter — setup',
    root: '.setup',
    async drive(d) {
      await d.get(baseUrl + '/tools/life-counter');
      await d.executeScript(
        // Only the counter's own keys. `localStorage.clear()` also takes `auth_token`, which
        // signs the browser out — and the state after this one then captures a logged-out screen
        // with nothing on it to say why.
        "Object.keys(localStorage).filter((k) => k.startsWith('mtg.life-counter'))" +
          '.forEach((k) => localStorage.removeItem(k));',
      );
      await d.get(baseUrl + '/tools/life-counter');
      await d.wait(until.elementLocated(By.css('.setup')), 20000);
      await sleep(500);
    },
  },
  {
    id: 'life-counter-seat-sheet',
    label: 'Life counter — seat sheet',
    root: '.sheet',
    extra: `return {
      tabs: [...document.querySelectorAll('.sheet-tab')].map((b) => b.textContent.trim()),
      counterRows: document.querySelectorAll('.sheet-body .row').length,
    };`,
    async drive(d) {
      await openSeatSheet(d, 'Counters');
    },
  },
  {
    id: 'life-counter-commander-damage',
    label: 'Life counter — commander damage',
    root: '.sheet',
    extra: `return {
      // One row per opponent commander, not per opponent (CR 702.124d). Three other seats
      // with one commander each, plus the partners toggle, is four rows.
      rows: document.querySelectorAll('.sheet-body .row').length,
    };`,
    async drive(d) {
      await openSeatSheet(d, 'Commander');
    },
  },
  {
    id: 'life-counter-seat-tab',
    label: 'Life counter — seat, signed in',
    root: '.sheet',
    extra: `return {
      // Present only once a seat has signed in; absent on a machine with no credentials,
      // which is a legitimate capture of the same tab rather than a failure.
      recordCells: [...document.querySelectorAll('.record-cell dt')].map((d) => d.textContent.trim()),
      signedIn: !!document.querySelector('.signin-block .row-name'),
    };`,
    async drive(d) {
      await openSeatSheet(d, 'Seat');

      // The record block only exists for a signed-in seat, and signing in at a seat is its
      // own act — the app's session does not confer it, which is the whole point.
      if (!username || !password) return;

      await d.executeScript(`
        const b = [...document.querySelectorAll('.link-btn')]
          .find((x) => /Sign in at this seat/.test(x.textContent));
        if (b) b.click();
      `);
      await sleep(400);
      const form = await d.findElements(By.css('.signin-form input[name="username"]'));
      if (form.length === 0) return;

      await form[0].sendKeys(username);
      await d.findElement(By.css('.signin-form input[name="password"]')).sendKeys(password);
      await d.executeScript(`document.querySelector('.signin-form .primary-btn').click();`);
      await sleep(1600);
    },
  },
  {
    id: 'life-counter-backdrop',
    label: 'Life counter — backdrop picker',
    root: '.picker',
    async drive(d) {
      await openSeatSheet(d, 'Seat');
      await d.executeScript(`
        [...document.querySelectorAll('.link-btn')]
          .find((b) => /picture/i.test(b.textContent)).click();
      `);
      await d.wait(until.elementLocated(By.css('.picker')), 10000);
      await sleep(600);
    },
  },
  {
    id: 'tools-hub',
    label: 'Tools hub',
    root: '.tools',
    async drive(d) {
      await d.get(baseUrl + '/tools');
      await d.wait(until.elementLocated(By.css('.tool-card')), 20000);
      await sleep(500);
    },
  },
  {
    id: 'ai-build-brief',
    label: 'AI builder — brief form',
    root: '.ab-card',
    async drive(d) {
      await armAiBuildReplay(d);
      await ensureSignedIn(d);
      await d.get(baseUrl + '/deck/build');
  await skipFeatureIntro(d);
      await d.wait(until.elementLocated(By.css('.ab-textarea')), 20000);
      await sleep(1200);
    },
  },
  {
    id: 'ai-build-suggestions',
    label: 'AI builder — commander shortlist (10)',
    // The whole page: the shortlist's own <section> carries no class, and the audit that
    // matters here is whether ten tiles overflow 375px, which is a page-level question.
    root: '.ab-page',
    // Ten, not the four this screen had only ever been looked at with. The shortlist is
    // capped at twelve, so ten is the count the layout actually has to survive.
    extra: `return {
      commanders: document.querySelectorAll('.ab-cmd').length,
      firstTileHeight: Math.round((document.querySelector('.ab-cmd') || {getBoundingClientRect:()=>({height:0})}).getBoundingClientRect().height),
    };`,
    async drive(d) {
      await toSuggestions(d);
    },
  },
  {
    id: 'ai-build-progress',
    label: 'AI builder — building',
    root: '.ab-page',
    extra: `const bar = document.querySelector('.ab-bar, .ab-track > *');
      const stage = document.querySelector('.ab-stage');
      return {
        stage: stage ? stage.textContent.trim() : null,
        barWidth: bar ? Math.round(bar.getBoundingClientRect().width) : null,
        indeterminate: bar ? bar.classList.contains('is-indeterminate') : null,
      };`,
    async drive(d) {
      await toSuggestions(d);
      // Slowed right down, or there is no such moment to photograph: at full speed the
      // recorded stream lands in about a fifth of a second and the build is over before
      // the bar has painted.
      await paceAiBuildReplay(d);
      await d.executeScript("document.querySelector('.ab-cmd .ab-btn-primary').click();");
      await sleep(2600);
      await d.executeScript(
        "const t = document.querySelector('.ab-track'); if (t) t.scrollIntoView({block:'center'});",
      );
      await sleep(400);
    },
  },
  {
    id: 'ai-build-review',
    label: 'AI builder — review tabs',
    root: '.ab-review',
    extra: `return {
      tabs: Array.from(document.querySelectorAll('.ab-review-tab')).map(t => t.textContent.trim().replace(/\s+/g, ' ')),
      rowsInOpenTab: document.querySelectorAll('.ab-row-btn').length,
    };`,
    async drive(d) {
      await toReview(d);
      // The review block starts ~2,200px down a phone page, so an unscrolled shot is a
      // picture of the summary and tells you nothing about the list.
      await d.executeScript(
        "document.querySelector('.ab-review-tabs').scrollIntoView({block:'start'});",
      );
      await sleep(500);
    },
  },
  {
    id: 'ai-build-card-modal',
    label: 'AI builder — card modal from a review row',
    root: '.card-modal',
    // The real app-card-modal, opened from the plan. A lightbox stood here once and the
    // difference is not visible in a screenshot of the row.
    async drive(d) {
      await toReview(d);
      await d.executeScript("document.querySelector('.ab-row-btn').click();");
      await d.wait(until.elementLocated(By.css('.card-modal')), 15000);
      await sleep(1400);
    },
  },
  {
    id: 'commander-charts',
    label: 'Commander charts — Compleat palette',
    root: 'app-commander-charts',
    async drive(d) {
      await d.get(baseUrl + '/community/commanders');
      await d.wait(until.elementLocated(By.css('a[href*="/commanders/"], .cl-card')), 20000);
      const first = await d.findElement(By.css('a[href*="/commanders/"], .cl-card'));
      await d.executeScript('arguments[0].click();', first);
      await d.wait(until.elementLocated(By.css('app-commander-charts')), 20000);
      await d.executeScript("document.querySelector('app-commander-charts').scrollIntoView();");
    },
  },
  {
    id: 'card-modal',
    label: 'Card modal',
    root: '.card-modal',
    // Reached via a commander page, not Home search: /api/cards/search is behind auth and
    // 401s for a logged-out run, while /commanders/:oracleId is public and mounts the
    // same app-card-modal. Same component, same measurements, no credentials needed.
    async drive(d) {
      await d.get(baseUrl + '/community/commanders');
      await d.wait(
        until.elementLocated(By.css('.commander-card, .cl-card, a[href*="/commanders/"]')),
        20000,
      );
      await sleep(2000);
      const first = await d.findElement(
        By.css('a[href*="/commanders/"], .commander-card, .cl-card'),
      );
      await d.executeScript('arguments[0].click();', first);

      // Wait for the detail page rather than sleeping at it. The 3.5s guess held while this
      // state ran early in a short run; once the run grew it started clicking whatever was
      // still on screen from the list, and the modal never opened.
      await d.wait(until.elementLocated(By.css('.commander-detail-page')), 20000);
      await d.wait(
        until.elementLocated(By.css('.card-tile, .cd-card, img[src*="scryfall"], .card-img')),
        20000,
      );
      await sleep(800);

      // Any card image on the commander page opens the modal.
      const card = await d.findElement(
        By.css('.card-tile, .cd-card, img[src*="scryfall"], .card-img'),
      );
      await d.executeScript('arguments[0].scrollIntoView({block:"center"});', card);
      await sleep(500);
      await d.executeScript('arguments[0].click();', card);
      await d.wait(until.elementLocated(By.css('.card-modal')), 12000);
      await sleep(1500);
    },
  },
  {
    // The modal's Printings strip (MtgEngine#463): its own component, at the foot of the
    // modal's scroll, so the card-modal capture above never shows it.
    id: 'card-modal-printings',
    label: 'Card modal — Printings strip',
    root: 'app-card-printings',
    async drive(d) {
      await STATES.find((state) => state.id === 'card-modal').drive(d);
      await d.wait(until.elementLocated(By.css('app-card-printings .modal-printing-chip')), 15000);
      await d.executeScript(
        "document.querySelector('app-card-printings').scrollIntoView({block:'center'});",
      );
      await sleep(500);
    },
  },
  {
    id: 'forum-filters-collapsed',
    label: 'Forum — filters collapsed (default)',
    root: '.forum-filters',
    async drive(d) {
      await d.get(baseUrl + '/community/forum');
      await d.wait(until.elementLocated(By.css('.forum-filters')), 15000);
      await sleep(2200);
    },
  },
  {
    id: 'forum-filters-open',
    label: 'Forum — filters expanded',
    root: '.forum-filters',
    async drive(d) {
      await d.get(baseUrl + '/community/forum');
      await d.wait(until.elementLocated(By.css('.ff-menu-btn')), 15000);
      await sleep(2000);
      const btn = await d.findElement(By.css('.ff-menu-btn'));
      await d.executeScript('arguments[0].click();', btn);
      await sleep(1200);
    },
  },
  {
    id: 'forum-list-view',
    label: 'Forum — list layout',
    root: '.posts-list',
    async drive(d) {
      await d.get(baseUrl + '/community/forum');
      await d.wait(until.elementLocated(By.css('.ff-view-toggle')), 12000);
      await sleep(1500);
      const btns = await d.findElements(By.css('.ff-view-btn'));
      await d.executeScript('arguments[0].click();', btns[1]); // list
      await d.wait(until.elementLocated(By.css('.posts-list')), 10000);
      await sleep(1200);
    },
  },
  {
    id: 'forum-grid-view',
    label: 'Forum — grid layout',
    root: '.posts-grid',
    async drive(d) {
      await d.get(baseUrl + '/community/forum');
      await d.wait(until.elementLocated(By.css('.ff-view-toggle')), 15000);
      await sleep(1500);
      // Click grid explicitly rather than trusting the default: the view mode persists,
      // so whichever of these two states ran last would decide what the other one sees.
      const btns = await d.findElements(By.css('.ff-view-btn'));
      await d.executeScript('arguments[0].click();', btns[0]);
      await d.wait(until.elementLocated(By.css('.posts-grid')), 10000);
      await sleep(1200);
    },
  },
  {
    id: 'community-tabs-players',
    label: 'Community tabs — landing on the last tab',
    root: '.community-tabs',
    async drive(d) {
      await d.get(baseUrl + '/community/players');
      await d.wait(until.elementLocated(By.css('.community-tabs')), 12000);
      await sleep(1600);
    },
    // The question this state exists to answer: is the ACTIVE tab actually on screen?
    extra: `
      const strip = document.querySelector('.community-tabs');
      const active = strip && strip.querySelector('.community-tab.active');
      if (!strip || !active) return { activeVisible: null };
      const s = strip.getBoundingClientRect(), a = active.getBoundingClientRect();
      return {
        activeLabel: active.textContent.trim(),
        activeVisible: a.left >= s.left - 1 && a.right <= s.right + 1,
        scrollLeft: Math.round(strip.scrollLeft),
        scrollable: strip.scrollWidth > strip.clientWidth + 1,
        fadeClasses: strip.className.match(/can-scroll-(left|right)/g) || [],
      };
    `,
  },
  // ---- Rules knowledge base -------------------------------------------------
  //
  // The page is a master-detail: below $bp-nav the list and the article share one column
  // and replace each other, so "the list fits" says nothing about the article and vice
  // versa. Both halves, all three lists, and the sheet that opens over a card are states
  // shoot.js never reaches — it only ever sees /kb's initial paint.
  {
    id: 'kb-keywords',
    label: 'Rules — keyword list (324 entries)',
    root: '.kb-sidebar',
    async drive(d) {
      await d.get(baseUrl + '/kb');
      await d.wait(until.elementLocated(By.css('.kb-tabs')), 20000);
      await sleep(2000);
      await d.executeScript(
        `[...document.querySelectorAll('.kb-tabs button')]
           .find((b) => b.textContent.trim().toLowerCase() === 'keywords').click();`,
      );
      await sleep(1500);
    },
    // Names are the content of this list. The standard puts ellipsis last, after giving
    // the text the width, so count anything the row had to cut.
    extra: `
      const labels = [...document.querySelectorAll('.sidebar-item .item-label')];
      const cut = labels.filter((l) => l.scrollWidth > l.clientWidth + 1);
      return {
        rows: labels.length,
        truncatedNames: cut.length,
        worst: cut.slice(0, 4).map((l) => l.textContent.trim()),
      };
    `,
  },
  {
    id: 'kb-glossary',
    label: 'Rules — glossary list',
    root: '.kb-sidebar',
    async drive(d) {
      await d.get(baseUrl + '/kb');
      await d.wait(until.elementLocated(By.css('.kb-tabs')), 20000);
      await sleep(2000);
      await d.executeScript(
        `[...document.querySelectorAll('.kb-tabs button')]
           .find((b) => b.textContent.trim().toLowerCase() === 'glossary').click();`,
      );
      await sleep(2000);
    },
  },
  {
    id: 'kb-search',
    label: 'Rules — search results',
    root: '.kb-sidebar',
    async drive(d) {
      await d.get(baseUrl + '/kb');
      await d.wait(until.elementLocated(By.css('.kb-sidebar input')), 20000);
      await sleep(1800);
      const box = await d.findElement(By.css('.kb-sidebar input'));
      await box.click();
      await box.sendKeys('summoning sickness');
      await sleep(2200);
    },
    // A hit is a kind badge, a reference and a snippet on one row; the snippet is the only
    // part allowed to clamp.
    extra: `
      const hits = [...document.querySelectorAll('.sidebar-item.hit')];
      const refs = hits.map((h) => h.querySelector('.hit-ref')).filter(Boolean);
      return {
        hits: hits.length,
        truncatedRefs: refs.filter((r) => r.scrollWidth > r.clientWidth + 1).length,
      };
    `,
  },
  {
    id: 'kb-rule-group',
    label: 'Rules — a rule group, detail pane',
    root: '.kb-detail',
    async drive(d) {
      await d.get(baseUrl + '/kb?group=509');
      await d.wait(until.elementLocated(By.css('app-rule-block')), 20000);
      await sleep(2000);
    },
    // The detail replaces the list on a phone, so the way back has to be present and
    // tappable or the pane is a dead end.
    extra: `
      const back = document.querySelector('.kb-back');
      const b = back && back.getBoundingClientRect();
      return {
        ruleBlocks: document.querySelectorAll('app-rule-block').length,
        subrules: document.querySelectorAll('.subrule').length,
        backVisible: !!back && getComputedStyle(back).display !== 'none',
        backTap: b ? Math.round(b.height) : null,
      };
    `,
  },
  {
    id: 'kb-keyword',
    label: 'Rules — a keyword, detail pane',
    root: '.kb-detail',
    async drive(d) {
      await d.get(baseUrl + '/kb?kw=Cascade');
      await d.wait(until.elementLocated(By.css('.detail-card')), 20000);
      await sleep(2000);
    },
  },
  {
    id: 'keyword-sheet',
    label: 'Keyword sheet over card text',
    root: '.kws-panel',
    // Driven from the commander page for the same reason card-modal is: it renders card
    // text through the same pipe and is public, so this runs without credentials.
    //
    // It walks the list rather than trusting the first entry: plenty of commanders have
    // no keyword at all ("At the beginning of your end step, you may sacrifice...") and
    // a driver that assumed one reported this state as broken when it was working.
    async drive(d) {
      for (let i = 0; i < 8; i++) {
        await d.get(baseUrl + '/community/commanders');
        await d.wait(
          until.elementLocated(By.css('a[href*="/commanders/"], .commander-card, .cl-card')),
          20000,
        );
        await sleep(1800);

        const opened = await d.executeScript(
          `const list = [...document.querySelectorAll('a[href*="/commanders/"], .commander-card, .cl-card')];
           if (!list[arguments[0]]) return false;
           list[arguments[0]].click();
           return true;`,
          i,
        );
        if (!opened) break;
        await sleep(3200);

        const hasKeyword = await d.executeScript(
          `return document.querySelectorAll('a.kw-link').length > 0;`,
        );
        if (!hasKeyword) continue;

        await d.executeScript(
          `const a = document.querySelector('a.kw-link');
           a.scrollIntoView({ block: 'center' });
           a.click();`,
        );
        await d.wait(until.elementLocated(By.css('.kws-panel')), 15000);
        await sleep(1800);
        return;
      }

      throw new Error('no commander in the first 8 renders a keyword in its rules text');
    },
    // Below $bp-phone this is a full-screen sheet, so the backdrop is covered and the X is
    // the only visible way out — it has to clear $tap-min.
    extra: `
      const panel = document.querySelector('.kws-panel');
      const close = document.querySelector('.kws-close');
      const p = panel && panel.getBoundingClientRect();
      const c = close && close.getBoundingClientRect();
      return {
        keyword: document.querySelector('.kws-title')?.textContent.trim() ?? null,
        fullScreen: p ? Math.round(p.width) === window.innerWidth : null,
        closeTap: c ? Math.round(Math.min(c.width, c.height)) : null,
        cardStillBehind: !!document.querySelector('.modal-oracle, .cd-oracle, [class*="oracle"]'),
      };
    `,
  },
  {
    id: 'players-grid',
    label: 'Players — directory grid',
    root: '.pl-grid',
    async drive(d) {
      await d.get(baseUrl + '/community/players');
      await d.wait(until.elementLocated(By.css('.pl-card')), 12000);
      await sleep(1200);
    },
    // Rows carry an avatar, a name and two stat clusters. The question at 375px is whether
    // the stats stay on the row rather than being pushed off its right edge.
    extra: `
      const card = document.querySelector('.pl-card');
      if (!card) return { cards: 0 };
      const stats = card.querySelector('.pl-stats');
      return {
        cards: document.querySelectorAll('.pl-card').length,
        cardWidth: Math.round(card.getBoundingClientRect().width),
        statsInside: stats ? stats.getBoundingClientRect().right <= card.getBoundingClientRect().right + 1 : null,
      };
    `,
  },

  // ---- Report, hide and block (MtgEngine#139) -----------------------------------
  //
  // The menu and the report sheet only appear on someone else's deck, so these open the
  // first published deck the signed-in account did not write.
  {
    id: 'forum-report-dialog',
    label: 'Forum deck — report sheet open',
    root: '.report-modal',
    async drive(d) {
      await ensureSignedIn(d);
      await d.get(baseUrl + '/community/forum');
      await d.wait(until.elementLocated(By.css('.post-card')), 15000);
      await sleep(1200);
      const me = await d.executeScript('return localStorage.getItem("auth_username");');
      const href = await d.executeScript(
        'var me = arguments[0];' +
          "var cards = [...document.querySelectorAll('.post-card')];" +
          "var other = cards.find(function (c) { var a = c.querySelector('a[href^=\"/u/\"]');" +
          ' return a && a.textContent.trim().toLowerCase() !== (me || "").toLowerCase(); });' +
          "return other ? other.getAttribute('href') : null;",
        me,
      );
      if (!href) throw new Error('no published deck by another account to report');
      await d.get(baseUrl + href);
      await d.wait(until.elementLocated(By.css('.post-menu .content-menu-btn')), 15000);
      await sleep(800);
      await d.findElement(By.css('.post-menu .content-menu-btn')).click();
      await d.wait(until.elementLocated(By.css('.content-menu [role=menuitem]')), 5000);
      await d.findElement(By.css('.content-menu [role=menuitem]')).click();
      await d.wait(until.elementLocated(By.css('.report-modal')), 5000);
      await sleep(600);
    },
  },
  {
    id: 'account-hidden-and-blocked',
    label: 'Account & security — hidden and blocked',
    root: 'app-account-safety',
    async drive(d) {
      await ensureSignedIn(d);
      await d.get(baseUrl + '/account/security');
      await d.wait(until.elementLocated(By.css('app-account-safety h3')), 15000);
      await sleep(1200);
    },
  },

  {
    id: 'account-sharing-switches',
    label: 'Account & security — what others can see',
    root: 'app-account-visibility',
    async drive(d) {
      await ensureSignedIn(d);
      await d.get(baseUrl + '/account/security');
      await d.wait(until.elementLocated(By.css('app-account-visibility .ctl-switch')), 15000);
      await sleep(1200);
    },
  },
  // The windows of Account & security (MtgEngine#1200). Nothing is typed or sent. The code
  // window needs an unverified account, so the page is told its account is one.
  ...[
    ['username', '.change-username', 'app-username-dialog .account-panel'],
    ['password', '.change-password', 'app-password-dialog .account-panel'],
    ['email', '.change-email', 'app-email-dialog .account-panel'],
    ['code', '.enter-code', 'app-code-dialog .account-panel', UNVERIFIED_ACCOUNT],
    ['delete', '.delete-account', 'app-delete-dialog .account-panel'],
  ].map(([id, opener, , fake]) => ({
    id: 'account-window-' + id,
    label: 'Account & security — ' + id + ' window',
    // The window is moved to the body, so its overlay is the root, not its host.
    root: '.account-overlay',
    async drive(d) {
      await ensureSignedIn(d);
      // Run in the next page before the app loads, and taken back so no later state gets it.
      const added =
        fake &&
        (await d.sendAndGetDevToolsCommand('Page.addScriptToEvaluateOnNewDocument', {
          source: fake,
        }));
      try {
        await d.get(baseUrl + '/account/security');
        const button = await d.wait(until.elementLocated(By.css(opener)), 15000);
        await sleep(800);
        await d.executeScript('arguments[0].click()', button);
        await d.wait(until.elementLocated(By.css('.account-panel-body')), 5000);
        await sleep(600);
      } finally {
        if (added) await d.sendDevToolsCommand('Page.removeScriptToEvaluateOnNewDocument', added);
      }
    },
  })),

  // ---- Profile ---------------------------------------------------------------
  //
  // Two states because the page has two halves that never share the screen: the stat
  // tiles and rails above the tab strip, and whichever tab is open below it.
  {
    id: 'profile-decks',
    label: 'Profile — stats and decks tab',
    root: '.up-page',
    async drive(d) {
      // Sign in first, and then look at *that* account's profile.
      //
      // This state never did either: it went straight to /u/<username from .env>, which is
      // empty on a machine without credentials, so every run opened /u/unknown — a profile with
      // no tabs on it — and then waited eight seconds for a panel that could not appear. It has
      // failed on every capture run since it was written.
      const signedIn = await trySignIn(d);
      const who = await d.executeScript('return localStorage.getItem("auth_username");');
      console.log(
        '    (profile-comments: signedIn=' + signedIn + ' who=' + JSON.stringify(who) + ')',
      );
      await d.get(baseUrl + '/u/' + (who || username || 'unknown'));
      await d.wait(until.elementLocated(By.css('.up-tabs')), 12000);
      await sleep(1400);
    },
    // The tiles are the part most likely to overflow: six of them, three across at 375px,
    // each holding a number that grows with the account.
    extra: `
      const tiles = [...document.querySelectorAll('.up-stat')];
      if (!tiles.length) return { tiles: 0 };
      const widths = tiles.map((t) => Math.round(t.getBoundingClientRect().width));
      return {
        tiles: tiles.length,
        perRow: tiles.filter((t) => Math.abs(t.getBoundingClientRect().top - tiles[0].getBoundingClientRect().top) < 2).length,
        minWidth: Math.min(...widths),
      };
    `,
  },
  {
    id: 'profile-comments',
    label: 'Profile — comment history tab',
    root: '.up-page',
    async drive(d) {
      await d.get(baseUrl + '/u/' + (username || 'unknown'));
      await d.wait(until.elementLocated(By.css('.up-tabs')), 12000);
      await sleep(1200);
      // By its label, not its position: the index assumed a tab order, and when the click
      // landed on the wrong one this waited eight seconds for a panel that was never going to
      // open. The tab renders its panel whether or not there are any comments in it.
      const clicked = await d.executeScript(
        [
          'var tab = [].slice.call(document.querySelectorAll(".up-tab"))',
          '  .filter(function (t) { return /comment/i.test(t.textContent); })[0];',
          'if (!tab) return null;',
          'tab.click();',
          'return tab.textContent.trim().replace(/\s+/g, " ");',
        ].join(''),
      );
      if (!clicked) {
        throw new Error('no Comments tab on this profile');
      }
      await d.wait(until.elementLocated(By.css('.up-comments')), 8000);
      await sleep(900);
    },
  },
];

function parseArgs(argv) {
  const out = { dpr: 1, devices: ['iphone-se', 'pixel-8', 'desktop'], only: null };
  for (const a of argv.slice(2)) {
    const m = /^--([a-z]+)=(.*)$/.exec(a);
    if (!m) continue;
    if (m[1] === 'dpr') out.dpr = Number(m[2]);
    if (m[1] === 'devices') out.devices = m[2].split(',').map((s) => s.trim());
    // Ids or id prefixes. Re-running one state while working on it beat sitting through
    // the whole sheet, and the whole sheet is what you ran to see one screen.
    if (m[1] === 'only')
      out.only = m[2]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
  }
  return out;
}

async function freshStateDriver(device,dpr) {
    const d = await buildDriver({ device, dpr });
    // Each document opens the branded intro and makes its application content inert.
    // Finish that transition before a state types into or clicks its controls.
    const navigate=d.get.bind(d);
    d.get=async (url) => {
      await navigate(url);
      if(url.startsWith(baseUrl)) {
        await d.wait(until.elementLocated(By.css('app-navbar,.intro-skip')),15000);
        await skipFeatureIntro(d);
      }
    };
  return d;
}

(async () => {
  const args = parseArgs(process.argv);
  const devices = DEVICES.filter((d) => args.devices.includes(d.id));
  const states = args.only
    ? STATES.filter((s) => args.only.some((p) => s.id === p || s.id.startsWith(p)))
    : STATES;
  if (!states.length) {
    console.error(`No states match --only=${args.only.join(',')}`);
    process.exit(1);
  }
  const outDir = path.join(__dirname, 'screenshots');
  const results = [];

  for (const device of devices) {
    console.log(`\n=== ${device.label} (${device.width}x${device.height}) ===`);
    const devDir = path.join(outDir, device.id);
    fs.mkdirSync(devDir, { recursive: true });
    let d = await freshStateDriver(device,args.dpr);
    try {
      for (const state of states) {
        // Draft restoration is real behavior. Each builder fixture uses a fresh temporary
        // Chrome profile so it starts from its own stage without deleting saved drafts.
        if(state.id.startsWith('ai-build-')) {await d.quit();d=await freshStateDriver(device,args.dpr);}
        try {
          await state.drive(d);
          await d.wait(async () => !(await d.findElements(By.css('.brand-intro'))).length, 12000);
          await d.wait(()=>d.executeScript("return document.getAnimations().filter(a=>a.playState==='running' && Number.isFinite(a.effect?.getComputedTiming().endTime)).length===0"),10000);
          const visibleRoot = await d.wait(until.elementLocated(By.css(state.root)), 5000);
          await d.wait(until.elementIsVisible(visibleRoot), 5000, 'Capture root is hidden: ' + state.root);
          const audit = await d.executeScript(AUDIT, state.root);
          const extra = state.extra ? await d.executeScript(state.extra) : null;
          const file = path.join(devDir, `state-${state.id}.png`);
          fs.writeFileSync(file, await d.takeScreenshot(), 'base64');

          results.push({
            device: device.id,
            deviceLabel: device.label,
            state: state.id,
            label: state.label,
            file: path.relative(outDir, file).replace(/\\/g, '/'),
            ...audit,
            extra,
          });

          if (audit.missing) {
            console.log(`  ${state.id.padEnd(24)} root not found (${state.root})`);
          } else {
            const flags = [
              audit.overflowsX ? 'OVERFLOWS-X' : '',
              audit.overflowsY ? 'OVERFLOWS-Y' : '',
            ]
              .filter(Boolean)
              .join(' ');
            console.log(
              `  ${state.id.padEnd(24)} ${String(audit.box.w + 'x' + audit.box.h).padEnd(11)} @${audit.box.l},${audit.box.t} ` +
                `${(flags || 'fits').padEnd(22)} ${audit.smallTargets} small`,
            );
            if (extra) console.log(`      ${JSON.stringify(extra)}`);
          }
        } catch (e) {
          try {
            const diagnostic = await d.executeScript(`return {url:location.pathname,authError:document.querySelector('.auth-error')?.textContent?.trim()??null,builderError:document.querySelector('.ab-error')?.textContent?.trim()??null,intro:!!document.querySelector('.brand-intro'),inert:document.querySelector('.app-shell')?.hasAttribute('inert'),shortlist:document.querySelectorAll('.ab-cmd').length,reviewRows:document.querySelectorAll('.ab-row-btn').length,replayHits:(window.__aiReplayHits??[]).filter(u=>u.includes('commander-suggestions')||u.includes('ai-build/plan/stream'))};`);
            console.log('  Failure diagnostics '+JSON.stringify(diagnostic));
            fs.writeFileSync(path.join(devDir, 'state-'+state.id+'-failure.png'),await d.takeScreenshot(),'base64');
          } catch (diagnosticError) { console.log('  Failure capture unavailable: '+diagnosticError.message); }
          console.log(`  ${state.id.padEnd(24)} FAILED: ${e.message.split('\n')[0]}`);
          results.push({
            device: device.id,
            state: state.id,
            label: state.label,
            error: e.message,
          });
        } finally {
          // A state that changes a remembered setting puts it back for the states after it.
          if (state.after) await state.after(d).catch((e) => console.log(`  ${state.id} after: ${e.message.split('\n')[0]}`));
        }
      }
    } finally {
      await d.quit();
    }
  }

  // A filtered run contributes its states and leaves the rest of the file alone. Writing
  // only what this run measured would tell check-ui-audit that every other state had
  // stopped working, which is exactly what happened the first time --only was used.
  const statesFile = path.join(outDir, 'states.json');
  let merged = results;
  if (args.only && fs.existsSync(statesFile)) {
    const measured = new Set(results.map((r) => `${r.device}:${r.state}`));
    let previous = [];
    try {
      previous = JSON.parse(fs.readFileSync(statesFile, 'utf8'));
    } catch {
      previous = [];
    }
    merged = previous.filter((r) => !measured.has(`${r.device}:${r.state}`)).concat(results);
  }

  fs.writeFileSync(statesFile, JSON.stringify(merged, null, 2));
  if (results.some((r) => r.error || r.missing)) process.exitCode = 1;
  console.log(
    `
Wrote ${results.length} state(s) to ${outDir}` +
      (args.only ? ` (merged into ${merged.length} total)` : ''),
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
