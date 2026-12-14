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
  const EDGES = ['top', 'right', 'bottom', 'left'] as const;
  // A fixed box is laid out against the viewport less any scrollbar, as the menus are.
  const viewport = () => ({ left: 0, top: 0, right: root.clientWidth, bottom: root.clientHeight });

  afterEach(() => EDGES.forEach((edge) => root.style.removeProperty(`--safe-${edge}`)));

  it('is the whole viewport where the screen has no notch', () => {
    expect(safeAreaBox(document)).toEqual(viewport());
  });

  it('comes in from each edge by that edge inset on a notched screen', () => {
    // A phone on its side: the notch on the left, the rounded corners on the right.
    [47, 21, 34, 59].forEach((px, i) => root.style.setProperty(`--safe-${EDGES[i]}`, `${px}px`));
    const { right, bottom } = viewport();
    expect(safeAreaBox(document)).toEqual({
      left: 59,
      top: 47,
      right: right - 21,
      bottom: bottom - 34,
    });
  });

  it('leaves nothing behind in the page it measured', () => {
    const probes = () => document.querySelectorAll('div[style*="--safe-"]').length;
    const before = probes();
    safeAreaBox(document);
    expect(probes()).toBe(before);
  });
});
