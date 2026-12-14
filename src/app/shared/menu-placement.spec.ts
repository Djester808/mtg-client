import { placeMenu } from './menu-placement';

/**
 * A 400 x 800 screen with a notch: 50 off the top, 30 off the bottom, 20 off each side.
 * The defaults are gap 4 and edge 8, so the menu's room is 28..372 across and 58..762 down.
 */
describe('placeMenu', () => {
  const safe = { left: 20, top: 50, right: 380, bottom: 770 };
  const size = { width: 100, height: 200 };
  const at = (left: number, top: number, w = 40, h = 30) => ({
    left,
    top,
    right: left + w,
    bottom: top + h,
  });

  it('opens below the anchor, its foot kept above the bottom inset', () => {
    expect(placeMenu(at(100, 100), size, safe)).toEqual({ left: 100, top: 134, maxHeight: 628 });
  });

  it('still opens below when the menu exactly fits there', () => {
    // 770 - 8 - 4 - 200 = 558: the anchor's bottom edge that leaves exactly 200 below.
    expect(placeMenu(at(100, 528), size, safe).top).toBe(562);
  });

  it('flips above the anchor when it does not fit below and there is more room above', () => {
    expect(placeMenu(at(100, 529), size, safe)).toEqual({ left: 100, top: 325, maxHeight: 200 });
  });

  it('stays below, and scrolls, when there is no more room above than below', () => {
    // 304 of room above the anchor and 304 below, neither enough for a 400-high menu.
    const anchor = { left: 100, top: 366, right: 140, bottom: 454 };
    const placed = placeMenu(anchor, { width: 100, height: 400 }, safe);
    expect(placed.top).toBe(458);
    expect(placed.maxHeight).toBe(304);
  });

  it('stops a flipped menu at the top inset and lets it scroll', () => {
    const placed = placeMenu(at(100, 300, 40, 440), { width: 100, height: 400 }, safe);
    expect(placed.top).toBe(58);
    expect(placed.maxHeight).toBe(238);
  });

  it('opens below the top inset when its anchor is up under it', () => {
    expect(placeMenu(at(100, 10), size, safe)).toEqual({ left: 100, top: 58, maxHeight: 704 });
  });

  it('ends above the bottom inset when its anchor is down in it', () => {
    // A press at y 790, inside the 30px home-indicator zone.
    const point = { left: 100, top: 790, right: 100, bottom: 790 };
    expect(placeMenu(point, size, safe)).toEqual({ left: 100, top: 562, maxHeight: 200 });
  });

  it('pulls a menu back inside the right inset', () => {
    expect(placeMenu(at(330, 100), size, safe).left).toBe(272);
  });

  it('pushes a menu out from under the left inset', () => {
    expect(placeMenu(at(5, 100), size, safe).left).toBe(28);
  });

  it('keeps the left edge on screen when the menu is wider than the safe area', () => {
    expect(placeMenu(at(100, 100), { width: 500, height: 200 }, safe).left).toBe(28);
  });

  it('lines its right edge up with the anchor when aligned to the end', () => {
    expect(placeMenu(at(200, 100), size, safe, { align: 'end' }).left).toBe(140);
  });

  it('uses the gap and edge it is given', () => {
    const point = { left: 390, top: 100, right: 390, bottom: 100 };
    expect(placeMenu(point, size, safe, { gap: 0, edge: 4 })).toEqual({
      left: 276,
      top: 100,
      maxHeight: 666,
    });
  });
});
