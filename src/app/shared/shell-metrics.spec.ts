import { navBarBottom } from './shell-metrics';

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

  it('is 0 for a document with no window to compute styles in', () => {
    expect(navBarBottom(document.implementation.createHTMLDocument(''))).toBe(0);
  });

  it('is 0 in a document that does not carry the shell tokens', () => {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    try {
      expect(navBarBottom(frame.contentDocument as Document)).toBe(0);
    } finally {
      frame.remove();
    }
  });
});
