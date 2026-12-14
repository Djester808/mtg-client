import { isTouchTap } from './touch-tap';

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
