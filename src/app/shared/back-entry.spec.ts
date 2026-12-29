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

  it('holds a push back while an entry of its kind is leaving, and makes it once', () => {
    const first = new BackEntry('layer', 'one');
    const second = new BackEntry('layer', 'two');
    first.push();
    first.release();
    second.push();
    second.push();
    expect(second.pending).toBeTrue();
    expect(state).toEqual({ layer: 'one' });
    dispatchEvent(new PopStateEvent('popstate'));
    expect(second.pending).toBeFalse();
    expect(state).toEqual({ layer: 'two' });
    expect(history.pushState).toHaveBeenCalledTimes(2);
  });

  it('drops a waiting push on release, without a second Back', () => {
    const entry = new BackEntry('layer');
    entry.push();
    entry.release();
    entry.push();
    entry.release();
    expect(entry.pending).toBeFalse();
    dispatchEvent(new PopStateEvent('popstate'));
    expect(history.pushState).toHaveBeenCalledTimes(1);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('does not hold back a push of another kind', () => {
    const entry = new BackEntry('layer');
    entry.push();
    entry.release();
    const other = new BackEntry('other');
    other.push();
    expect(other.pending).toBeFalse();
    expect(other.held).toBeTrue();
  });

  it('steps off an unheld entry of its kind once, and no other', () => {
    state = { other: true };
    new BackEntry('layer').stepOff();
    expect(back).not.toHaveBeenCalled();
    state = { layer: 'gone' };
    new BackEntry('layer', 'a').stepOff();
    new BackEntry('layer', 'b').stepOff();
    expect(back).toHaveBeenCalledTimes(1);
  });
});
