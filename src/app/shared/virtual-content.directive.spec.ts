import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { VirtualContentDirective } from './virtual-content.directive';
@Component({
  standalone: true,
  imports: [VirtualContentDirective],
  template: '<div class="slot"><span *appVirtualContent>Card content</span></div>',
})
class HostComponent {}
// The binder's grid: a 300 px scroll box (like .grid-area) inside an unscrolled overflow
// wrapper (like .detail-body). One slot sits 200 px below the box's visible bottom, inside
// the 500 px margin; the other sits 1000 px below it, outside the margin.
@Component({
  standalone: true,
  imports: [VirtualContentDirective],
  template: `
    <div style="height: 300px; overflow: auto">
      <div style="overflow: hidden">
        <div style="height: 500px"></div>
        <div class="near"><span *appVirtualContent>Near card</span></div>
        <div style="height: 800px"></div>
        <div class="far"><span *appVirtualContent>Far card</span></div>
      </div>
    </div>
  `,
})
class ScrollBoxHostComponent {}
describe('Virtual card content', () => {
  it('keeps a card 200 px below its scroll box drawn and releases one past the 500 px margin', async () => {
    const f = TestBed.createComponent(ScrollBoxHostComponent);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    // The far card's release is the sign the observers have reported (MtgEngine#535).
    for (let frame = 0; frame < 60 && el.querySelector('.far span'); frame++)
      await new Promise((done) => requestAnimationFrame(done));
    expect(el.querySelector('.far span')).toBeNull();
    expect(el.querySelector('.near span')?.textContent).toBe('Near card');
    f.destroy();
  });

  it('releases offscreen views, keeps a sized slot, recreates on return and disconnects', () => {
    let callback: IntersectionObserverCallback = () => {};
    const disconnect = jasmine.createSpy();
    const observe = jasmine.createSpy();
    spyOn(window, 'IntersectionObserver').and.callFake(function (cb: IntersectionObserverCallback) {
      callback = cb;
      return {
        observe,
        disconnect,
        unobserve: () => {},
        takeRecords: () => [],
        root: null,
        rootMargin: '',
        thresholds: [],
      };
    } as never);
    const f = TestBed.createComponent(HostComponent);
    f.detectChanges();
    const slot = f.nativeElement.querySelector('.slot') as HTMLElement;
    spyOn(slot, 'getBoundingClientRect').and.returnValue({ width: 200, height: 300 } as DOMRect);
    expect(slot.querySelector('span')).not.toBeNull();
    callback(
      [{ isIntersecting: false }] as IntersectionObserverEntry[],
      {} as IntersectionObserver,
    );
    expect(slot.querySelector('span')).toBeNull();
    expect(slot.style.minHeight).toBe('300px');
    callback([{ isIntersecting: true }] as IntersectionObserverEntry[], {} as IntersectionObserver);
    expect(slot.querySelector('span')?.textContent).toBe('Card content');
    expect(slot.style.minHeight).toBe('');
    f.destroy();
    expect(disconnect).toHaveBeenCalled();
  });
});
