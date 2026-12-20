import { drawScanFrame, readAccent, watchAccent } from './scan-overlay';

// MtgEngine#568: the frame drawn over the camera takes its colour from the stylesheet's `--accent`
// instead of a gold of its own. These draw onto a real canvas and read the pixels back.
describe('scan frame overlay', () => {
  const ACCENT = 'rgb(10, 200, 30)';
  // The tracked card; the frame sits 10 px outside it, so its top-left corner is at (40, 40).
  const REGION = { x: 50, y: 50, w: 100, h: 100 };

  let ctx: CanvasRenderingContext2D;
  beforeEach(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 220;
    canvas.height = 220;
    ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  });

  const pixel = (x: number, y: number) => Array.from(ctx.getImageData(x, y, 1, 1).data);
  const draw = (analyzing: boolean, now = 0, region: typeof REGION | null = REGION) =>
    drawScanFrame(ctx, 220, 220, region, analyzing, ACCENT, now);

  describe('readAccent', () => {
    let host: HTMLElement;
    beforeEach(() => {
      host = document.createElement('div');
      document.body.appendChild(host);
    });
    afterEach(() => host.remove());

    it('reads the colour the stylesheet gives --accent', () => {
      host.style.setProperty('--accent', ACCENT);
      expect(readAccent(host)).toBe(ACCENT);
    });

    it('is the app accent when nothing overrides it', () => {
      expect(readAccent(host)).toBe(
        getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
      );
      expect(readAccent(host)).not.toBe('');
    });

    it('falls back to the system highlight when no --accent is defined', () => {
      host.style.setProperty('--accent', 'initial');
      expect(readAccent(host)).toBe('Highlight');
    });

    // Forced colours replace the app's palette with the user's system colours, but a canvas is not
    // recoloured: the frame has to ask for the system colour itself.
    it('is the system highlight in forced colours, whatever --accent says', () => {
      host.style.setProperty('--accent', ACCENT);
      spyOn(window, 'matchMedia').and.callFake(
        (q: string) => ({ matches: q === '(forced-colors: active)' }) as MediaQueryList,
      );
      expect(readAccent(host)).toBe('Highlight');
    });
  });

  describe('watchAccent', () => {
    let host: HTMLElement;
    let queries: Map<string, { matches: boolean; fire: () => void; listeners: Set<() => void> }>;
    beforeEach(() => {
      host = document.createElement('div');
      host.style.setProperty('--accent', ACCENT);
      document.body.appendChild(host);
      queries = new Map();
      spyOn(window, 'matchMedia').and.callFake((q: string) => {
        if (!queries.has(q)) {
          const listeners = new Set<() => void>();
          queries.set(q, { matches: false, listeners, fire: () => listeners.forEach((l) => l()) });
        }
        const entry = queries.get(q)!;
        return {
          get matches() {
            return entry.matches;
          },
          addEventListener: (_: string, l: () => void) => entry.listeners.add(l),
          removeEventListener: (_: string, l: () => void) => entry.listeners.delete(l),
        } as unknown as MediaQueryList;
      });
    });
    afterEach(() => host.remove());

    it('hands over the system highlight when forced colours switch on, and the accent when off', () => {
      const seen: string[] = [];
      watchAccent(host, (c) => seen.push(c));
      const forced = queries.get('(forced-colors: active)')!;
      forced.matches = true;
      forced.fire();
      forced.matches = false;
      forced.fire();
      expect(seen).toEqual(['Highlight', ACCENT]);
    });

    it('re-reads the accent when the colour scheme flips', () => {
      const seen: string[] = [];
      watchAccent(host, (c) => seen.push(c));
      host.style.setProperty('--accent', 'rgb(1, 2, 3)');
      queries.get('(prefers-color-scheme: dark)')!.fire();
      expect(seen).toEqual(['rgb(1, 2, 3)']);
    });

    it('stops listening when told to, so a closed camera is not called back', () => {
      const seen: string[] = [];
      const stop = watchAccent(host, (c) => seen.push(c));
      stop();
      for (const q of queries.values()) q.fire();
      expect(seen).toEqual([]);
      for (const q of queries.values()) expect(q.listeners.size).toBe(0);
    });
  });

  it('draws the corner accents in exactly the accent colour', () => {
    draw(false);
    // The top-left accent runs along y = 40 from x = 40 to 58.
    expect(pixel(50, 40)).toEqual([10, 200, 30, 255]);
    // ...and down x = 40 from y = 40 to 58.
    expect(pixel(40, 50)).toEqual([10, 200, 30, 255]);
  });

  it('draws all four corners', () => {
    draw(false);
    // Frame spans (40, 40) to (160, 160).
    for (const [x, y] of [
      [150, 40], // top right, along the top
      [40, 150], // bottom left, up the left side
      [160, 150], // bottom right, up the right side
      [150, 160], // bottom right, along the bottom
    ])
      expect(pixel(x, y)).toEqual([10, 200, 30, 255]);
  });

  it('draws a still border at 85% and a glow at 20% while idle', () => {
    draw(false);
    // Mid-edge, clear of the corner accents: the border over the glow.
    expect(pixel(100, 40)[3]).toBeCloseTo(224, -1);
    // Just outside the border: the glow alone.
    expect(pixel(100, 37)[3]).toBeCloseTo(51, -1);
    expect(pixel(100, 40).slice(0, 3)).toEqual([10, 200, 30]);
  });

  it('draws a solid border and a stronger glow while a scan is in flight', () => {
    draw(true);
    expect(pixel(100, 37)[3]).toBeCloseTo(102, -1);
    // The border is dashed: on at the start of a dash, off in the gap after it.
    expect(pixel(92, 40)[3]).toBe(255);
    expect(pixel(100, 40)[3]).toBeCloseTo(102, -1);
  });

  it('marches the dashes as time passes', () => {
    draw(true, 240);
    // 240 ms moves the pattern 6 px along, so the gap at x = 100 is now a dash.
    expect(pixel(100, 40)[3]).toBe(255);
    ctx.clearRect(0, 0, 220, 220);
    // A full period later, the pattern is back where it started.
    draw(true, 640);
    expect(pixel(100, 40)[3]).toBeCloseTo(102, -1);
  });

  it('keeps the dashes off the next frame once the scan is over', () => {
    draw(true);
    draw(false);
    expect(pixel(100, 40)[3]).toBeCloseTo(224, -1);
  });

  it('clears the last frame and draws nothing when no card is tracked', () => {
    draw(false);
    draw(false, 0, null);
    expect(Array.from(ctx.getImageData(0, 0, 220, 220).data).every((v) => v === 0)).toBeTrue();
  });

  it('leaves the context as it found it, so later drawing is not faded, dashed or recoloured', () => {
    draw(true);
    expect(ctx.globalAlpha).toBe(1);
    expect(ctx.getLineDash()).toEqual([]);
    expect(ctx.lineWidth).toBe(1);
    expect(ctx.strokeStyle).toBe('#000000');
  });

  it('keeps the frame inside the canvas near the far edges too', () => {
    draw(false, 0, { x: 190, y: 190, w: 100, h: 100 });
    // Clamped to the 220 px canvas: the bottom-right accent runs up x = 220.
    expect(pixel(219, 210)).toEqual([10, 200, 30, 255]);
  });

  it('marches the dashes forward, not back', () => {
    draw(true, 120);
    // 120 ms moves the pattern 3 px forward: x = 100 is inside a dash. Backwards it is in a gap.
    expect(pixel(100, 40)[3]).toBe(255);
  });

  it('keeps the frame inside the canvas near an edge', () => {
    draw(false, 0, { x: 4, y: 4, w: 100, h: 100 });
    // Clamped to 0, so the corner accent sits on the canvas edge at (0, 0).
    expect(pixel(10, 0)).toEqual([10, 200, 30, 255]);
  });
});
