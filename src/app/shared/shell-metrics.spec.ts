import { navBarBottom, safeAreaBox } from './shell-metrics';

/**
 * Karma loads global.scss, so these read the real tokens. A desktop browser has no safe-area
 * inset, so a notch is stood in for by setting --safe-top on the root, which is exactly what
 * env(safe-area-inset-top) feeds on a phone.
 */
describe('navBarBottom', () => {
  const root = document.documentElement;

  afterEach(() => root.style.removeProperty('--safe-top'));

  it('is the bar height where the screen has no notch', () => {
    expect(navBarBottom(document)).toBe(52);
  });

  it('moves down by the top inset on a notched screen', () => {
    root.style.setProperty('--safe-top', '47px');
    expect(navBarBottom(document)).toBe(99);
  });

  it('leaves nothing behind in the page it measured', () => {
    const probes = () => document.querySelectorAll('div[style*="--nav-top"]').length;
    const before = probes();
    navBarBottom(document);
    navBarBottom(document);
    expect(probes()).toBe(before);
  });

  it('is 0, the top of the screen, in a document that does not carry the shell tokens', () => {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    try {
      expect(navBarBottom(frame.contentDocument as Document)).toBe(0);
    } finally {
      frame.remove();
    }
  });
});

describe('safeAreaBox', () => {
  const root = document.documentElement;
  const edges = ['top', 'right', 'bottom', 'left'];

  afterEach(() => edges.forEach((e) => root.style.removeProperty(`--safe-${e}`)));

  it('is the whole viewport where the screen has no insets', () => {
    expect(safeAreaBox(document)).toEqual({
      top: 0,
      right: root.clientWidth,
      bottom: root.clientHeight,
      left: 0,
    });
  });

  it('stands each edge in by its own inset', () => {
    edges.forEach((e, i) => root.style.setProperty(`--safe-${e}`, `${(i + 1) * 10}px`));
    expect(safeAreaBox(document)).toEqual({
      top: 10,
      right: root.clientWidth - 20,
      bottom: root.clientHeight - 30,
      left: 40,
    });
  });

  it('leaves nothing behind in the page it measured', () => {
    const count = document.body.childElementCount;
    safeAreaBox(document);
    expect(document.body.childElementCount).toBe(count);
  });
});
