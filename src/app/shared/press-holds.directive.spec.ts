import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PressHoldsDirective } from './press-holds.directive';

@Component({
  standalone: true,
  imports: [PressHoldsDirective],
  template: '<aside appPressHolds><button type="button">Format</button></aside>',
})
class HostComponent {}

describe('PressHoldsDirective', () => {
  let panel: HTMLElement;
  let button: HTMLElement;
  let running: Animation[];

  beforeEach(() => {
    const fixture = TestBed.createComponent(HostComponent);
    panel = fixture.nativeElement.querySelector('aside');
    button = panel.querySelector('button')!;
    fixture.detectChanges();
    running = [];
  });

  afterEach(() => running.forEach((a) => a.cancel()));

  const slide = (el: Element) => {
    const a = el.animate([{ transform: 'translateX(100%)' }, { transform: 'none' }], 1_000_000);
    running.push(a);
    return a;
  };
  const fire = (target: EventTarget, type: string, init: PointerEventInit = {}) =>
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, ...init }));

  it('stays gone when the held motion was cancelled before the release', () => {
    const a = slide(panel);
    fire(button, 'pointerdown');
    a.cancel();
    fire(document, 'pointerup');
    expect(a.playState).toBe('idle');
  });

  // A context menu can swallow the release, and a second finger is not the press.
  for (const [what, init] of [
    ['the right button', { button: 2 }],
    ['the middle button', { button: 1 }],
    ['a second finger', { isPrimary: false }],
  ] as const) {
    it(`does not hold for ${what}`, () => {
      const a = slide(panel);
      fire(button, 'pointerdown', init);
      expect(a.playState).toBe('running');
    });
  }

  for (const end of ['pointerup', 'pointercancel']) {
    it(`holds the sliding panel from the press to ${end}`, () => {
      const a = slide(panel);
      fire(button, 'pointerdown');
      expect(a.playState).toBe('paused');
      fire(document, end);
      expect(a.playState).toBe('running');
    });
  }

  it('leaves motion it did not hold as it was, and lets go only once', () => {
    const paused = slide(panel);
    paused.pause();
    const held = slide(panel);
    fire(button, 'pointerdown');
    fire(document, 'pointerup');
    expect(paused.playState).toBe('paused');
    expect(held.playState).toBe('running');
    // A later pause is another owner's: neither kind of release may undo it.
    held.pause();
    fire(document, 'pointerup');
    fire(document, 'pointercancel');
    expect(held.playState).toBe('paused');
  });

  it('holds nothing inside the panel, and listens for no release when nothing moves', () => {
    const inner = slide(button);
    const listen = spyOn(window, 'addEventListener').and.callThrough();
    fire(button, 'pointerdown');
    expect(inner.playState).toBe('running');
    expect(listen).not.toHaveBeenCalled();
  });
});
