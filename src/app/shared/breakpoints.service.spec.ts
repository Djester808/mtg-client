import { SHORT_LANDSCAPE_QUERY } from './breakpoints.service';

/**
 * Asks a media query of a frame of the given size: a frame's own window answers for its own
 * viewport, so a spec can try sizes the Karma window is not.
 */
async function matchesAt(query: string, width: number, height: number): Promise<boolean> {
  const frame = document.createElement('iframe');
  frame.style.cssText = `position: fixed; left: -10000px; top: 0; border: 0; width: ${width}px; height: ${height}px`;
  document.body.appendChild(frame);
  try {
    await new Promise((r) => requestAnimationFrame(r));
    return frame.contentWindow!.matchMedia(query).matches;
  } finally {
    frame.remove();
  }
}

// The deck's header rail takes the board switch and the drawer buttons on a short landscape
// screen (MtgEngine#555). The question must agree with `short-landscape()` in
// styles/_breakpoints.scss: $bp-short (540px) of height or less, wider than tall, from
// $bp-phone (640px) of width.
describe('SHORT_LANDSCAPE_QUERY', () => {
  it('holds for phones on their side, from the smallest to the largest', async () => {
    for (const [w, h] of [
      [667, 375],
      [844, 390],
      [932, 430],
    ])
      expect(await matchesAt(SHORT_LANDSCAPE_QUERY, w, h))
        .withContext(`${w} x ${h}`)
        .toBeTrue();
  });

  it('holds at its edges: $bp-phone wide and $bp-short tall', async () => {
    expect(await matchesAt(SHORT_LANDSCAPE_QUERY, 640, 540)).toBeTrue();
  });

  it('does not hold one pixel past either edge', async () => {
    expect(await matchesAt(SHORT_LANDSCAPE_QUERY, 639, 375))
      .withContext('639 wide')
      .toBeFalse();
    expect(await matchesAt(SHORT_LANDSCAPE_QUERY, 800, 541))
      .withContext('541 tall')
      .toBeFalse();
  });

  it('is the question the stylesheet asks: short-landscape() compiles to exactly this query', () => {
    // The rail's own rules and the template's choice of parent must flip on the same pixel, so
    // the query here is checked against the compiled global styles, not against restated numbers.
    const asked = matchMedia(SHORT_LANDSCAPE_QUERY).media;
    /** A sheet's rules, or none for one from another origin, which cannot be read. */
    const rules = (sheet: CSSStyleSheet): CSSRule[] => {
      try {
        return Array.from(sheet.cssRules);
      } catch {
        return [];
      }
    };
    const compiled = Array.from(document.styleSheets)
      .flatMap(rules)
      .filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule);
    expect(compiled.length).toBeGreaterThan(0);
    expect(compiled.some((rule) => rule.media.mediaText === asked))
      .withContext(`no @media rule reads "${asked}"`)
      .toBeTrue();
  });

  it('does not hold for a phone held upright', async () => {
    expect(await matchesAt(SHORT_LANDSCAPE_QUERY, 375, 667)).toBeFalse();
  });
});
