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
    expect(placeMenu(at(100, 100), size, safe)).toEqual({
      left: 100,
      top: 134,
      maxHeight: 628,
      maxWidth: 272,
      bottom: null,
    });
  });

  it('still opens below when the menu exactly fits there', () => {
    // 770 - 8 - 4 - 200 = 558: the anchor's bottom edge that leaves exactly 200 below.
    expect(placeMenu(at(100, 528), size, safe).top).toBe(562);
  });

  it('flips above the anchor when it does not fit below and there is more room above', () => {
    expect(placeMenu(at(100, 529), size, safe)).toEqual({
      left: 100,
      top: 325,
      maxHeight: 200,
      maxWidth: 272,
      bottom: 525,
    });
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
    expect(placeMenu(at(100, 10), size, safe)).toEqual({
      left: 100,
      top: 58,
      maxHeight: 704,
      maxWidth: 272,
      bottom: null,
    });
  });

  it('ends above the bottom inset when its anchor is down in it', () => {
    // A press at y 790, inside the 30px home-indicator zone.
    const point = { left: 100, top: 790, right: 100, bottom: 790 };
    expect(placeMenu(point, size, safe)).toEqual({
      left: 100,
      top: 562,
      maxHeight: 200,
      maxWidth: 272,
      bottom: 762,
    });
  });

  it('pulls a menu back inside the right inset', () => {
    expect(placeMenu(at(330, 100), size, safe).left).toBe(272);
  });

  it('pushes a menu out from under the left inset', () => {
    expect(placeMenu(at(5, 100), size, safe).left).toBe(28);
  });

  it('keeps both edges inside the safe area when the menu is wider than it', () => {
    const placed = placeMenu(at(100, 100), { width: 500, height: 200 }, safe);
    expect(placed.left).toBe(28);
    // 380 - 8 - 28: capped at maxWidth, its right edge stops at the right inset's margin.
    expect(placed.maxWidth).toBe(344);
  });

  it('never asks for a negative width when the edge margins leave no room', () => {
    // edge 200 puts the left edge at 220, past 380 - 200: no room is 0, not -40.
    expect(placeMenu(at(100, 100), size, safe, { edge: 200 }).maxWidth).toBe(0);
  });

  it('gives an end-aligned menu the room from its left edge to the right inset', () => {
    expect(placeMenu(at(300, 100), size, safe, { align: 'end' })).toEqual(
      jasmine.objectContaining({ left: 240, maxWidth: 132 }),
    );
  });

  describe('without a height', () => {
    const width = { width: 100 };

    it('opens below when there is more room below, up to the bottom inset', () => {
      expect(placeMenu(at(100, 300), width, safe)).toEqual(
        jasmine.objectContaining({ top: 334, maxHeight: 428, bottom: null }),
      );
    });

    it('pins its foot to the anchor and grows up to the top inset when above is roomier', () => {
      // Room above 500 - 4 - 8 - 50 = 438; below 770 - 530 - 12 = 228.
      expect(placeMenu(at(100, 500), width, safe)).toEqual(
        jasmine.objectContaining({ top: 58, maxHeight: 438, bottom: 496 }),
      );
    });

    it('stays below when the room is equal', () => {
      const anchor = { left: 100, top: 366, right: 140, bottom: 454 };
      expect(placeMenu(anchor, width, safe).bottom).toBeNull();
    });
  });

  it('never asks for a negative height when the anchor covers the safe area', () => {
    const placed = placeMenu({ left: 0, top: 0, right: 400, bottom: 800 }, size, safe);
    expect(placed.maxHeight).toBe(0);
    const flipped = placeMenu({ left: 0, top: 765, right: 400, bottom: 800 }, size, {
      ...safe,
      top: 760,
    });
    expect(flipped.bottom).not.toBeNull();
    expect(flipped.maxHeight).toBe(0);
  });

  it('lines its right edge up with the anchor when aligned to the end', () => {
    expect(placeMenu(at(200, 100), size, safe, { align: 'end' }).left).toBe(140);
  });

  describe('asked to open above first', () => {
    const up = { prefer: 'above' } as const;

    it('opens above although it would fit below', () => {
      expect(placeMenu(at(100, 300), size, safe, up)).toEqual(
        jasmine.objectContaining({ top: 96, bottom: 296 }),
      );
    });

    it('still opens above when the menu exactly fits there', () => {
      // 58 + 200 + 4: the anchor's top edge that leaves exactly 200 above.
      expect(placeMenu(at(100, 262), size, safe, up).top).toBe(58);
    });

    it('opens below when it does not fit above and there is more room below', () => {
      expect(placeMenu(at(100, 261), size, safe, up)).toEqual(
        jasmine.objectContaining({ top: 295, bottom: null }),
      );
    });

    it('stays above, and scrolls, when below has no more room', () => {
      // 304 of room on both sides of the anchor, neither enough for a 400-high menu.
      const anchor = { left: 100, top: 366, right: 140, bottom: 454 };
      expect(placeMenu(anchor, { width: 100, height: 400 }, safe, up)).toEqual(
        jasmine.objectContaining({ top: 58, maxHeight: 304, bottom: 362 }),
      );
    });
  });

  it('lies over its anchor, inside the safe area, when `cover` and neither side holds it', () => {
    const tall = { width: 100, height: 500 };
    const anchor = at(100, 400);
    expect(placeMenu(anchor, tall, safe, { prefer: 'above' }).maxHeight).toBe(338);
    expect(placeMenu(anchor, tall, safe, { prefer: 'above', cover: true })).toEqual({
      left: 100,
      top: 58,
      maxHeight: 500,
      maxWidth: 272,
      bottom: 558,
    });
  });

  it('stays beside its anchor with `cover` when one side holds it', () => {
    const anchor = at(100, 400);
    expect(placeMenu(anchor, size, safe, { prefer: 'above', cover: true })).toEqual(
      placeMenu(anchor, size, safe, { prefer: 'above' }),
    );
  });

  it('scrolls in the safe area with `cover` when even that cannot hold it', () => {
    const huge = { width: 100, height: 900 };
    const place = placeMenu(at(100, 400), huge, safe, { cover: true });
    expect([place.top, place.maxHeight]).toEqual([58, 704]);
  });

  it('uses the gap and edge it is given', () => {
    const point = { left: 390, top: 100, right: 390, bottom: 100 };
    expect(placeMenu(point, size, safe, { gap: 0, edge: 4 })).toEqual({
      left: 276,
      top: 100,
      maxHeight: 666,
      maxWidth: 100,
      bottom: null,
    });
  });
});
