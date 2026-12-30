import { edgeMap } from './edge-map';

describe('edgeMap', () => {
  const W = 4;
  const H = 3;
  /** A frame whose right half has the given colour, on black. */
  const frame = (rgb: number[]) =>
    new Uint8ClampedArray(
      Array.from({ length: W * H }, (_, i) => [...(i % W < 2 ? [0, 0, 0] : rgb), 255]).flat(),
    );
  const inner = (rgb: number[]) => Array.from(edgeMap(frame(rgb), W, H).slice(W + 1, W + 3));

  it('finds the step between two halves, weighted by how bright each channel looks', () => {
    for (const [rgb, grey] of [
      [[100, 0, 0], 29.9],
      [[0, 100, 0], 58.7],
      [[0, 0, 100], 11.4],
    ] as const) {
      for (const value of inner([...rgb])) expect(value).toBeCloseTo(4 * grey, 3);
    }
  });

  it('is flat on a flat frame and leaves the border at zero', () => {
    expect(Array.from(edgeMap(frame([0, 0, 0]), W, H))).toEqual(Array(W * H).fill(0));
    expect(edgeMap(frame([255, 255, 255]), W, H)[0]).toBe(0);
  });
});
