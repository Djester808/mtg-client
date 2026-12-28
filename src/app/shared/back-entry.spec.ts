import { BackEntry } from './back-entry';

describe('BackEntry', () => {
  let state: Record<string, unknown> | null;
  let back: jasmine.Spy;
  beforeEach(() => {
    state = null;
    spyOn(history, 'pushState').and.callFake((data) => (state = data));
    spyOnProperty(history, 'state').and.callFake(() => state);
    back = spyOn(history, 'back');
    // A faked Back never lands, so no release is left on its way out from an earlier test.
    dispatchEvent(new PopStateEvent('popstate'));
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

  it('waits on its own entry, but not while that entry is being given back', () => {
    const entry = new BackEntry('layer');
    expect(entry.waiting).toBeFalse();
    entry.push();
    expect(entry.waiting).toBeTrue();
    entry.release();
    // Built again before Back has landed, as when a page moves a bar.
    expect(new BackEntry('layer').waiting).toBeFalse();
    expect(new BackEntry('other').waiting).toBeFalse();
    dispatchEvent(new PopStateEvent('popstate'));
    expect(entry.waiting).toBeTrue();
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
