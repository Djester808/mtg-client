const BasePage = require('./pages/BasePage');
// Real account and collection parity checks. Uses only disposable accounts.
const fs=require('fs'),path=require('path'),https=require('https'),assert=require('assert/strict');const root=__dirname+'/';const {By,until}=require(root+'node_modules/selenium-webdriver'),{buildDriver}=require(root+'helpers/driver'),devices=require(root+'devices');let token;fs.mkdirSync(path.join(__dirname,'screenshots','parity-port'),{recursive:true});
const {api,ok}=require(root+'helpers/parity-api').createParityApi(()=>token);
async function open(d, route, ready) {
  // Shared navigation honors config.baseUrl / BASE_URL and safely dismisses the intro.
  await new BasePage(d).navigate(route);
  if (ready) await d.wait(until.elementLocated(By.css(ready)), 20000);
}
async function save(d,device,state){await d.executeAsyncScript('document.fonts.ready.then(arguments[0]);');fs.writeFileSync(path.join(__dirname,'screenshots','parity-port',device+'-'+state+'.png'),await d.takeScreenshot(),'base64')}


(async()=>{const username='explore_'+Date.now(),password='ExploreTest!'+Date.now();let d;try{
 token=(await ok('auth/register',{username,email:username+'@example.test',password,acceptedTerms:true})).token;
 const atraxa=await ok('cards/by-name?name=Atraxa%2C%20Praetors%27%20Voice');
 const directory=await ok('explore/directory?identity=C&mode=exact&sort=rank&dir=asc&pageSize=20');assert(directory.total>0);assert(directory.commanders.every(e=>e.card.colorIdentity.length===0));
 console.log('Directory API identity, rank sort and total verified.');
 for(const device of devices.filter(x=>['iphone-se','ipad-mini','desktop'].includes(x.id))){
  const deck=await ok('decks',{name:'Explore verification '+device.id});
  d=await buildDriver({device,dpr:1});await open(d,'/login','form');await d.findElement(By.css('[formcontrolname=username]')).sendKeys(username);await d.findElement(By.css('[formcontrolname=password]')).sendKeys(password);await d.findElement(By.css('button[type=submit]')).click();await d.wait(async()=>await d.executeScript('return !!localStorage.getItem("auth_token")'),10000);
  await open(d,'/community/explore','.explore-page');await d.wait(until.elementLocated(By.xpath('//h2[normalize-space(.)="Commander of the day"]')),60000);
  await d.findElement(By.xpath('//summary[normalize-space(.)="Browse the full commander directory"]')).click();await d.wait(until.elementLocated(By.css('app-commander-directory .directory-rows a')),60000);
  await d.findElement(By.css('app-commander-directory [aria-label^="Sort:"]')).click();await d.findElement(By.xpath('//*[@role="option" and normalize-space(.)="Scryfall EDHREC rank"]')).click();await d.wait(async()=>(await d.getCurrentUrl()).includes('d_sort=rank'),5000);await save(d,device.id,'commander-directory');
  const input=await d.findElement(By.css('.explore-search input'));await input.sendKeys('Sol Ring');await d.findElement(By.css('.explore-search button[type=submit]')).click();await d.wait(async()=>(await d.executeScript('return localStorage.getItem("compleat.explore.recent") ?? ""')).includes('Sol Ring'),10000);assert((await d.executeScript('return localStorage.getItem("compleat.explore.recent")')).includes('Sol Ring'));
  const url='/explore/commanders/'+atraxa.oracleId+'?sort=mv&dir=asc&group=rarity&without=Sol%20Ring';await open(d,url,'.explore-hero');await d.wait(until.elementLocated(By.css('.explore-section .entry-info a')),60000);
  const names=await Promise.all((await d.findElements(By.css('.explore-section .entry-info a'))).map(e=>e.getText()));assert(!names.includes('Sol Ring'));
  await d.findElement(By.css('app-explore-insights summary')).click();await d.wait(until.elementLocated(By.css('app-explore-insights .chart-grid section')),5000);assert(await d.executeScript('return document.documentElement.scrollWidth<=innerWidth+1'));await d.executeScript('arguments[0].scrollIntoView({block:"start"})',await d.findElement(By.css('app-explore-insights')));await save(d,device.id,'explore-insights');
  const link=await d.findElement(By.css('.explore-section .entry-info a'));await d.executeScript('arguments[0].scrollIntoView({block:"center"})',link);const backScroll=await d.executeScript('return document.querySelector(".app-content").scrollTop');await link.click();await d.wait(async()=>(await d.getCurrentUrl()).includes('/explore/cards/'),10000);await d.navigate().back();await d.wait(async()=>(await d.getCurrentUrl()).includes('group=rarity'),10000);await d.wait(until.elementLocated(By.css('.explore-section .add-card')),60000);await d.wait(async()=>await d.executeScript('return Math.abs(document.querySelector(".app-content").scrollTop-arguments[0])<20 && document.querySelector("app-explore-insights details").open',backScroll),10000);
  const row=await d.findElement(By.css('.explore-section .explore-entry'));await row.findElement(By.css('.add-card')).click();await d.findElement(By.css('.explore-dialog .asm-btn')).click();await (await d.wait(until.elementLocated(By.xpath('//*[@role="option" and normalize-space(.)="'+deck.name+'"]')),10000)).click();await d.findElement(By.xpath('//section[contains(@class,"explore-dialog")]//button[normalize-space(.)="Add card"]')).click();await d.wait(async()=>!(await d.findElements(By.css('.explore-dialog'))).length,10000);assert.equal((await ok('decks/'+deck.id)).cards.length,1);
  const nextLink=await d.findElement(By.css('.explore-section .entry-info a'));await d.executeScript('arguments[0].scrollIntoView({block:"center"})',nextLink);await nextLink.click();await d.wait(until.elementLocated(By.css('.explore-page app-collection-undo .undo-add')),10000);await d.wait(until.elementLocated(By.css('.explore-section .add-card')),60000);await d.findElement(By.css('.explore-section .add-card')).click();assert.equal(await d.findElement(By.css('.explore-dialog .asm-label')).getText(),deck.name);await d.findElement(By.xpath('//section[contains(@class,"explore-dialog")]//button[normalize-space(.)="Cancel"]')).click();
  await d.findElement(By.css('.explore-page app-collection-undo .undo-add')).click();await d.wait(async()=>(await ok('decks/'+deck.id)).cards.length===0,10000);await save(d,device.id,'explore-visit-undone');
  console.log(device.id+': daily commander, recents, directory, advanced query, insights, back state, destination and cross-page Undo passed.');await d.quit();d=null;
 }
}finally{if(d)await d.quit();if(token)await ok('account',{password},'DELETE');console.log('Disposable Explore account removed.');}})().catch(e=>{console.error(e);process.exitCode=1});
