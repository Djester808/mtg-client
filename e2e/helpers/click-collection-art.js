const { By } = require('selenium-webdriver');

// A sticky filter panel can cover the top of the art. The middle can be under
// the hover strip. Send one real pointer action to exposed art on this device.
module.exports = async function clickCollectionArt(driver, art) {
  await driver.executeScript('arguments[0].scrollIntoView({block:"center",behavior:"instant"})', art);
  const point = await driver.wait(
    () => driver.executeScript((tile) => {
      const box = tile.getBoundingClientRect();
      const x = Math.floor(box.left + box.width * 0.75);
      for (let y = Math.max(8, Math.ceil(box.top + 14)); y < Math.min(innerHeight, box.bottom) - 6; y += 8) {
        const hit = document.elementFromPoint(x, y);
        if (hit && tile.contains(hit) && !hit.closest('button')) return { x, y };
      }
      return null;
    }, art),
    5000,
    'No exposed collection card art',
  );
  await driver.actions({ async: true }).move({ origin: 'viewport', ...point }).click().perform();

  // Chrome's mobile emulation sends a touch tap, which opens quantities first.
  const control = await driver.wait(async () => {
    const [visible] = await driver.findElements(By.css('.qty-sheet-details, app-card-modal .modal-title-btn'));
    return visible && (await visible.isDisplayed()) ? visible : null;
  }, 10000);
  if (await driver.executeScript('return arguments[0].matches(".qty-sheet-details")', control)) {
    await control.click();
  }
};
