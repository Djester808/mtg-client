import { drawStaleLine } from './stale-line-place';

describe('drawStaleLine', () => {
  let area: HTMLElement;
  let toSee: jasmine.Spy;

  /** A card area 100px high over five cards of 100px. `draw` puts a 40px line above them. */
  function drawFrom(scrollTop: number): boolean {
    area.scrollTop = scrollTop;
    return drawStaleLine(area, () => {
      const line = document.createElement('div');
      line.className = 'stale-rows';
      line.style.height = '40px';
      area.prepend(line);
    });
  }

  beforeEach(() => {
    area = document.createElement('div');
    area.style.cssText = 'height: 100px; overflow: auto; overflow-anchor: none';
    area.innerHTML = '<div class="card-wrap" style="height: 100px"></div>'.repeat(5);
    document.body.append(area);
    toSee = spyOn(Element.prototype, 'scrollIntoView');
  });
  afterEach(() => area.remove());

  it('brings the line into view up to half the card area down', () => {
    expect(drawFrom(50)).toBeTrue();
    expect(toSee).toHaveBeenCalledTimes(1);
    expect(area.scrollTop).toBe(0);
  });

  it('keeps the card in place past half the card area', () => {
    expect(drawFrom(51)).toBeFalse();
    expect(toSee).not.toHaveBeenCalled();
    // Down by the line's height, so the same card stands where it did.
    expect(area.scrollTop).toBe(91);
  });
});
