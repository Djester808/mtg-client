import { TestBed } from '@angular/core/testing';
import { CardOptionsMenuComponent } from './card-options-menu.component';
describe('CardOptionsMenuComponent', () => {
  it('offers the contextual action and respects its disabled state', () => {
    const fixture = TestBed.createComponent(CardOptionsMenuComponent);
    fixture.componentRef.setInput('actionLabel', 'Cast spell');
    fixture.componentRef.setInput('actionDisabled', true);
    fixture.detectChanges();
    const action = spyOn(fixture.componentInstance.action, 'emit');
    const button: HTMLButtonElement = fixture.nativeElement.querySelectorAll('button')[1];
    button.click();
    expect(action).not.toHaveBeenCalled();
    fixture.componentRef.setInput('actionDisabled', false);
    fixture.detectChanges();
    button.click();
    expect(action).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });
  it('emits inspection once without bubbling the click to outside dismiss handlers', () => {
    const fixture = TestBed.createComponent(CardOptionsMenuComponent);
    fixture.detectChanges();
    const inspect = spyOn(fixture.componentInstance.inspect, 'emit'),
      outside = jasmine.createSpy('outside');
    document.addEventListener('click', outside);
    try {
      fixture.nativeElement.querySelector('button').click();
      expect(inspect).toHaveBeenCalledTimes(1);
      expect(outside).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('click', outside);
      fixture.destroy();
    }
  });
  it('moves focus with arrows and dismisses only the menu on Escape', () => {
    const fixture = TestBed.createComponent(CardOptionsMenuComponent);
    fixture.detectChanges();
    const buttons = fixture.nativeElement.querySelectorAll('button');
    buttons[0].focus();
    fixture.componentInstance.key(
      new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }),
    );
    expect(document.activeElement).toBe(buttons[1]);
    const dismiss = spyOn(fixture.componentInstance.dismiss, 'emit'),
      event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    fixture.componentInstance.key(event);
    expect(event.defaultPrevented).toBeTrue();
    expect(dismiss).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });
  // The safe area (MtgEngine#259). A desktop browser has no notch, so --safe-* stand in for
  // env(safe-area-inset-*), which is all they read on a phone.
  describe('on a notched screen', () => {
    const root = document.documentElement;
    const INSETS = { top: 47, right: 21, bottom: 34, left: 59 };
    const setInsets = (insets: Partial<typeof INSETS>) =>
      Object.entries(insets).forEach(([edge, px]) =>
        root.style.setProperty(`--safe-${edge}`, `${px}px`),
      );
    afterEach(() => Object.keys(INSETS).forEach((e) => root.style.removeProperty(`--safe-${e}`)));

    function openAt(x: number, y: number) {
      const fixture = TestBed.createComponent(CardOptionsMenuComponent);
      fixture.componentRef.setInput('actionLabel', 'Cast spell');
      fixture.componentRef.setInput('x', x);
      fixture.componentRef.setInput('y', y);
      fixture.detectChanges();
      const box = () =>
        fixture.nativeElement.querySelector('.card-options').getBoundingClientRect();
      return { fixture, box };
    }

    it('opens from the bottom-right corner inside the right and bottom insets', () => {
      setInsets(INSETS);
      const { fixture, box } = openAt(innerWidth, innerHeight);
      expect(box().right).toBeLessThanOrEqual(root.clientWidth - INSETS.right);
      expect(box().bottom).toBeLessThanOrEqual(root.clientHeight - INSETS.bottom);
      fixture.destroy();
    });

    it('opens from the top-left corner clear of the notch', () => {
      setInsets(INSETS);
      const { fixture, box } = openAt(0, 0);
      expect(box().left).toBe(INSETS.left + 4);
      expect(box().top).toBe(INSETS.top + 4);
      fixture.destroy();
    });

    it('makes room for every extra action, so none of them has to be scrolled to', () => {
      setInsets(INSETS);
      const fixture = TestBed.createComponent(CardOptionsMenuComponent);
      fixture.componentRef.setInput('actionLabel', 'Cast spell');
      fixture.componentRef.setInput('extraActions', [
        { id: 'a', label: 'Add to deck' },
        { id: 'b', label: 'Add to collection' },
      ]);
      fixture.componentRef.setInput('x', innerWidth);
      fixture.componentRef.setInput('y', innerHeight);
      fixture.detectChanges();
      const menu: HTMLElement = fixture.nativeElement.querySelector('.card-options');
      expect(menu.scrollHeight).toBeLessThanOrEqual(menu.clientHeight);
      expect(menu.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        root.clientHeight - INSETS.bottom,
      );
      fixture.destroy();
    });

    it('follows the pointer when the host moves it while open', () => {
      const { fixture, box } = openAt(100, 100);
      fixture.componentRef.setInput('x', 150);
      fixture.componentRef.setInput('y', 120);
      fixture.detectChanges();
      expect([box().left, box().top]).toEqual([150, 120]);
      fixture.destroy();
    });

    it('lays itself out even when the host binds no position', () => {
      const fixture = TestBed.createComponent(CardOptionsMenuComponent);
      fixture.detectChanges();
      const menu: HTMLElement = fixture.nativeElement.querySelector('.card-options');
      expect(menu.getBoundingClientRect().height).toBeGreaterThan(0);
      expect(menu.scrollHeight).toBeLessThanOrEqual(menu.clientHeight);
      fixture.destroy();
    });

    it('moves off an inset that appears when the screen turns', () => {
      const { fixture, box } = openAt(0, 100);
      expect(box().left).toBe(4);
      setInsets({ left: INSETS.left });
      window.dispatchEvent(new Event('resize'));
      fixture.detectChanges();
      expect(box().left).toBe(INSETS.left + 4);
      fixture.destroy();
    });
  });

  it('restores focus to the original card when the menu closes', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const fixture = TestBed.createComponent(CardOptionsMenuComponent);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('button').focus();
    fixture.destroy();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
