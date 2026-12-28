import { BackEntry } from './back-entry';

describe('BackEntry', () => {
  let state: Record<string, unknown> | null;
  let back: jasmine.Spy;
  beforeEach(() => {
    state = null;
    spyOn(history, 'pushState').and.callFake((data) => (state = data));
    spyOnProperty(history, 'state').and.callFake(() => state);
    back = spyOn(history, 'back');
  });

  it('holds its entry over the page state, and gives it back', () => {
    state = { navigationId: 7 };
    const entry = new BackEntry('layer');
    expect(entry.held).toBeFalse();
    entry.push();
    expect(state).toEqual({ navigationId: 7, layer: true });
    expect(entry.held).toBeTrue();
    entry.release();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("leaves history alone on no entry and on another layer's mark", () => {
    const entry = new BackEntry('layer', 'mine');
    entry.release();
    state = { layer: 'theirs' };
    expect(entry.held).toBeFalse();
    entry.release();
    expect(back).not.toHaveBeenCalled();
  });
});
