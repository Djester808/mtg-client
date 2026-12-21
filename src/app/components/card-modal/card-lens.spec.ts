import { lensOver } from './card-lens';

// MtgEngine#740. The art here is 290 x 400 at (200, 120) in a 1280 x 800 window.
describe('lensOver', () => {
  const ART = new DOMRect(200, 120, 290, 400);
  const over = (clientX: number, clientY: number, width = 1280, height = 800) =>
    lensOver({ clientX, clientY }, ART, { width, height });

  it('centres the 220 px lens on the pointer and draws the art at three times its size', () => {
    expect(over(300, 270)).toEqual({
      x: 190,
      y: 160,
      // The pointer is 100, 150 into the art: 300, 450 zoomed, drawn at the lens's 110, 110.
      bgX: -190,
      bgY: -340,
      bgWidth: 870,
      bgHeight: 1200,
    });
  });

  it('keeps the whole lens on the glass at each edge, still showing the art under the pointer', () => {
    const topLeft = lensOver({ clientX: 30, clientY: 40 }, new DOMRect(10, 20, 290, 400), {
      width: 1280,
      height: 800,
    });
    expect(topLeft).toEqual(jasmine.objectContaining({ x: 0, y: 0, bgX: 50, bgY: 50 }));
    // Right and bottom edges of a 500 x 480 window.
    expect(over(480, 470, 500, 480)).toEqual(
      jasmine.objectContaining({ x: 280, y: 260, bgX: -730, bgY: -940 }),
    );
  });

  it('starts at the top left corner of a window smaller than the lens', () => {
    expect(over(210, 130, 180, 160)).toEqual(jasmine.objectContaining({ x: 0, y: 0 }));
  });
});
