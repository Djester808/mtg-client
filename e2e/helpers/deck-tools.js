// How the deck page's drawers are opened since MtgEngine#848: Stats and Mana are the two tabs
// of Insights, the commander has its own button on a wide screen, and the rest sit in More.
const { By, until } = require('selenium-webdriver');

const MORE_ITEMS = {
  commander: 'Commander',
  notes: 'Notes',
  suggest: 'Suggest cards',
  refine: 'Refine with AI',
  export: 'Export',
};

async function press(driver, locator) {
  const el = await driver.wait(until.elementLocated(locator), 10000);
  await driver.executeScript('arguments[0].click()', el);
  await driver.sleep(400);
}

/** Opens one of: stats, mana, commander, notes, suggest, refine, export. */
async function openDeckTool(driver, name) {
  if (name === 'stats' || name === 'mana') {
    await press(driver, By.css('.deck-insights-btn'));
    const tab = name === 'mana' ? 'Mana' : 'Stats';
    await press(
      driver,
      By.xpath(`//app-deck-insights-tabs//*[@role="radio"][normalize-space()="${tab}"]`),
    );
    return;
  }
  const own = await driver.findElements(By.css('.tool-btn--cmdr'));
  if (name === 'commander' && own.length) {
    await press(driver, By.css('.tool-btn--cmdr'));
    return;
  }
  const item = MORE_ITEMS[name];
  if (!item) throw new Error(`unknown deck tool "${name}"`);
  await press(driver, By.css('.deck-more-btn'));
  await press(
    driver,
    By.xpath(
      `//*[@id="deck-more-menu"]//*[@role="menuitem"][contains(normalize-space(),"${item}")]`,
    ),
  );
}

module.exports = { openDeckTool };
