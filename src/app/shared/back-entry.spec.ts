import { BackEntry } from './back-entry';

describe('BackEntry', () => {
  let state: Record<string, unknown> | null;
  let back: jasmine.Spy;
  let navigating: boolean;
  const router = { getCurrentNavigation: () => (navigating ? ({} as never) : null) };
  const make = (key = 'layer') => new BackEntry(key, router);
  beforeEach(() => {
    state = null;
    navigating = false;
    spyOn(history, 'pushState').and.callFake((data) => (state = data));
    spyOnProperty(history, 'state').and.callFake(() => state);
    back = spyOn(history, 'back');
    BackEntry.reset();
  });
  afterEach(() => BackEntry.reset());

  it('holds its entry over the page state, and gives it back', () => {
    state = { navigationId: 7 };
    const entry = make();
    expect(entry.held).toBeFalse();
    entry.push();
    expect(state).toEqual({ navigationId: 7, layer: jasmine.any(String) });
    expect(entry.held).toBeTrue();
    entry.release();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('holds only the entry of its last push, never one left by another', () => {
    const entry = make();
    state = { layer: true };
    expect(entry.held).toBeFalse();
    entry.release();
    entry.push();
    const first = state!;
    BackEntry.reset();
    entry.push();
    state = first;
    expect(entry.held).toBeFalse();
    entry.release();
    make().release();
    expect(back).not.toHaveBeenCalled();
  });

  it('does not go back while the router is navigating', () => {
    const entry = make();
    entry.push();
    navigating = true;
    entry.release();
    expect(back).not.toHaveBeenCalled();
    navigating = false;
    entry.release();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('holds a push back while an entry of its kind is leaving, and makes it once', () => {
    const first = make();
    const second = make();
    first.push();
    const left = state;
    first.release();
    second.push();
    second.push();
    expect(second.pending).toBeTrue();
    expect(state).toBe(left);
    dispatchEvent(new PopStateEvent('popstate'));
    expect(second.pending).toBeFalse();
    expect(second.held).toBeTrue();
    expect(history.pushState).toHaveBeenCalledTimes(2);
  });

  it('drops a waiting push on release, without a second Back', () => {
    const entry = make();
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
    const entry = make();
    entry.push();
    entry.release();
    const other = make('other');
    other.push();
    expect(other.pending).toBeFalse();
    expect(other.held).toBeTrue();
  });
});
