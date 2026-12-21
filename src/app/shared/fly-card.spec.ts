import { flyCardGhost, visibleRect } from './fly-card';

describe('visibleRect', () => {
  let host: HTMLElement;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => host.remove());

  function sized(width: number, height: number): HTMLElement {
    const el = document.createElement('div');
    el.style.cssText = `width: ${width}px; height: ${height}px`;
    host.appendChild(el);
    return el;
  }

  it('returns the rect of an element that is laid out on screen', () => {
    const rect = visibleRect(sized(120, 40));

    expect(rect?.width).toBe(120);
    expect(rect?.height).toBe(40);
  });

  it('returns null when there is no element', () => {
    expect(visibleRect(null)).toBeNull();
  });

  it('returns null for an element hidden by a collapsed panel', () => {
    const hidden = sized(120, 40);
    host.style.display = 'none';

    expect(visibleRect(hidden)).toBeNull();
  });

  it('returns null for a rect no larger than four pixels in either direction', () => {
    expect(visibleRect(sized(4, 40))).toBeNull();
    expect(visibleRect(sized(120, 4))).toBeNull();
  });

  it('accepts a rect just over four pixels in both directions', () => {
    expect(visibleRect(sized(5, 5))).not.toBeNull();
  });
});

describe('flyCardGhost', () => {
  const to = new DOMRect(500, 50, 100, 30);

  // Only the ghost this spec's own image made: other specs' fixed, image-backed divs in the
  // body (a drag ghost still gliding home, say) are not ours and must not be read or removed.
  function ghostEl(imageUrl = 'art.jpg'): HTMLElement | null {
    const ghosts = document.querySelectorAll<HTMLElement>(
      'body > div[style*="fixed"][style*="background-image"]',
    );
    return Array.from(ghosts).find((g) => g.style.backgroundImage.includes(imageUrl)) ?? null;
  }

  afterEach(() => {
    ghostEl()?.remove();
  });

  it('reads its own ghost when another spec left a fixed, image-backed div in the body', async () => {
    const stray = document.createElement('div');
    stray.style.cssText =
      'position: fixed; left: 0; top: 0; width: 244px; height: 24px; background-image: url("other.jpg")';
    document.body.appendChild(stray);
    try {
      const pending = flyCardGhost({ from: new DOMRect(10, 20, 64, 48), to, imageUrl: 'art.jpg' });

      const ghost = ghostEl()!;
      expect(ghost).not.toBe(stray);
      expect(ghost.style.width).toBe('64px');

      ghost.getAnimations().forEach((a) => a.cancel());
      await pending;
    } finally {
      stray.remove();
    }
  });

  it('resolves false without creating a ghost when inputs are missing', async () => {
    await expectAsync(flyCardGhost({ from: null, to, imageUrl: 'x.jpg' })).toBeResolvedTo(false);
    await expectAsync(
      flyCardGhost({ from: new DOMRect(0, 0, 40, 40), to: null, imageUrl: 'x.jpg' }),
    ).toBeResolvedTo(false);
    await expectAsync(
      flyCardGhost({ from: new DOMRect(0, 0, 40, 40), to, imageUrl: null }),
    ).toBeResolvedTo(false);
    expect(ghostEl('x.jpg')).toBeNull();
  });

  it('resolves false for a zero-width source rect', async () => {
    await expectAsync(
      flyCardGhost({ from: new DOMRect(10, 10, 0, 60), to, imageUrl: 'x.jpg' }),
    ).toBeResolvedTo(false);
  });

  it('creates a landscape ghost as-is from a landscape (art) source rect', async () => {
    const from = new DOMRect(10, 20, 64, 48);
    const pending = flyCardGhost({ from, to, imageUrl: 'art.jpg' });

    const ghost = ghostEl()!;
    expect(ghost).not.toBeNull();
    expect(ghost.style.width).toBe('64px');
    expect(ghost.style.height).toBe('48px');
    expect(ghost.style.left).toBe('10px');

    ghost.getAnimations().forEach((a) => a.cancel());
    await expectAsync(pending).toBeResolvedTo(false);
    expect(ghostEl()).toBeNull();
  });

  // A card added from a row in Suggestions' Show more flies out of a dialog on the dialog layer
  // ($z-dialog in styles/_layers.scss, 1200, and the card modal raised over it at 1202). At 320
  // the ghost flew under the dialog's backdrop, out of sight (MtgEngine#700).
  it('flies over the dialog layer, so a card added inside a dialog is seen leaving it', async () => {
    const pending = flyCardGhost({ from: new DOMRect(10, 20, 64, 48), to, imageUrl: 'art.jpg' });

    const ghost = ghostEl()!;
    expect(Number(getComputedStyle(ghost).zIndex)).toBeGreaterThan(1202);

    ghost.getAnimations().forEach((a) => a.cancel());
    await pending;
  });

  it('shrinks a portrait (whole-card) source rect to its art window', async () => {
    // A 100×140 card-shaped rect: the ghost must carry only the frame's art box.
    const from = new DOMRect(0, 0, 100, 140);
    const pending = flyCardGhost({ from, to, imageUrl: 'art.jpg' });

    const ghost = ghostEl()!;
    expect(ghost).not.toBeNull();
    expect(parseFloat(ghost.style.width)).toBeCloseTo(100 * 0.89, 1);
    expect(parseFloat(ghost.style.height)).toBeCloseTo(140 * 0.43, 1);
    // Landscape result: wider than tall, never the full frame.
    expect(parseFloat(ghost.style.width)).toBeGreaterThan(parseFloat(ghost.style.height));

    ghost.getAnimations().forEach((a) => a.cancel());
    await pending;
  });

  it('resolves true and removes the ghost when the flight finishes', async () => {
    const from = new DOMRect(10, 20, 64, 48);
    const pending = flyCardGhost({ from, to, imageUrl: 'art.jpg' });

    const ghost = ghostEl()!;
    const anim = ghost.getAnimations()[0];
    expect(anim).toBeDefined();
    anim.finish();

    await expectAsync(pending).toBeResolvedTo(true);
    expect(ghostEl()).toBeNull();
  });
});
