import { focusTappedCard, isTouchTap } from './touch-tap';

describe('focusTappedCard', () => {
  it('focuses the open button of the tile the tap landed on, not another tile’s', () => {
    const page = document.createElement('div');
    page.innerHTML =
      '<div class="tile" id="a"><button class="card-open"></button></div>' +
      '<div class="tile" id="b"><span class="art"></span><button class="card-open"></button></div>';
    document.body.appendChild(page);
    try {
      const b = page.querySelector<HTMLElement>('#b')!;
      b.addEventListener('click', (e) => focusTappedCard(e));
      page.querySelector<HTMLElement>('#b .art')!.click();
      expect(document.activeElement).toBe(b.querySelector('.card-open'));
    } finally {
      page.remove();
    }
  });

  // The finger is already on the card: focusing it must not scroll the grid under it.
  it('focuses without scrolling the page', () => {
    const tile = document.createElement('div');
    tile.innerHTML = '<button class="card-open"></button>';
    document.body.appendChild(tile);
    try {
      const focus = spyOn(tile.querySelector<HTMLElement>('.card-open')!, 'focus');
      tile.addEventListener('click', (e) => focusTappedCard(e));
      tile.click();
      expect(focus).toHaveBeenCalledOnceWith({ preventScroll: true });
    } finally {
      tile.remove();
    }
  });

  it('does nothing for a tile with no open button', () => {
    const tile = document.createElement('div');
    document.body.appendChild(tile);
    try {
      const before = document.activeElement;
      tile.addEventListener('click', (e) => focusTappedCard(e));
      expect(() => tile.click()).not.toThrow();
      expect(document.activeElement).toBe(before);
    } finally {
      tile.remove();
    }
  });
});

describe('isTouchTap', () => {
  const pointer = (pointerType: string) => new PointerEvent('click', { pointerType });
  const noDevice = () => false;
  const touchDevice = () => true;

  it('answers from the pointer that made the click', () => {
    expect(isTouchTap(pointer('touch'), noDevice))
      .withContext('finger on a hybrid laptop')
      .toBeTrue();
    expect(isTouchTap(pointer('mouse'), touchDevice))
      .withContext('mouse on a touch tablet')
      .toBeFalse();
    expect(isTouchTap(pointer('pen'), touchDevice))
      .withContext('a pen is not a finger')
      .toBeFalse();
  });

  // A click a script or an older browser makes carries no pointer type at all.
  it('falls back to the device when the click names no pointer', () => {
    const plain = new MouseEvent('click');
    expect(isTouchTap(plain, touchDevice)).toBeTrue();
    expect(isTouchTap(plain, noDevice)).toBeFalse();
  });
});
