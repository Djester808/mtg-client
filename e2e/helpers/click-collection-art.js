// The hover strip covers the center of a compact tile. Aim above it and to the
// right of Flip so this is a real pointer click on the printing at any zoom.
module.exports = async function clickCollectionArt(driver, art) {
  await driver.executeScript('arguments[0].scrollIntoView({block:"center",behavior:"instant"})', art);
  const { width, height } = await art.getRect();
  await driver.actions({ async: true })
    .move({ origin: art, x: Math.floor(width / 4), y: 16 - Math.floor(height / 2) })
    .click()
    .perform();
};
