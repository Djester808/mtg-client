import { NgFor, NgIf } from '@angular/common';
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
    spyOn(window, 'IntersectionObserver').and.callFake(function (cb: IntersectionObserverCallback) {
      callback = cb;
      return {
        observe: () => {},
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
    const entry = (isIntersecting: boolean) =>
      [
        { target: slot, isIntersecting, boundingClientRect: { width: 200, height: 300 } },
      ] as unknown as IntersectionObserverEntry[];
    expect(slot.querySelector('span')).not.toBeNull();
    callback(entry(false), {} as IntersectionObserver);
    expect(slot.querySelector('span')).toBeNull();
    expect(slot.style.minHeight).toBe('300px');
    callback(entry(true), {} as IntersectionObserver);
    expect(slot.querySelector('span')?.textContent).toBe('Card content');
    expect(slot.style.minHeight).toBe('');
    f.destroy();
    expect(disconnect).toHaveBeenCalled();
    // An entry queued before the slot went still arrives; it has nothing left to update.
    expect(() => callback(entry(true), {} as IntersectionObserver)).not.toThrow();
  });

  it('draws its content and tears down where IntersectionObserver is missing', () => {
    const native = window.IntersectionObserver;
    (window as { IntersectionObserver?: unknown }).IntersectionObserver = undefined;
    try {
      const f = TestBed.createComponent(HostComponent);
      f.detectChanges();
      expect(f.nativeElement.querySelector('.slot span')?.textContent).toBe('Card content');
      expect(() => f.destroy()).not.toThrow();
    } finally {
      window.IntersectionObserver = native;
    }
  });

  // MtgEngine#552: an observer per slot handed a fling's cards over one callback, and one
  // change-detection pass, at a time.
  describe('with one observer per scroll box', () => {
    let made: { observer: IntersectionObserver; disconnected: boolean; released: Element[] }[];
    beforeEach(() => {
      made = [];
      const Native = window.IntersectionObserver;
      spyOn(window, 'IntersectionObserver').and.callFake(function (
        cb: IntersectionObserverCallback,
        options?: IntersectionObserverInit,
      ) {
        const observer = new Native(cb, options);
        const record = { observer, disconnected: false, released: [] as Element[] };
        const disconnect = observer.disconnect.bind(observer);
        observer.disconnect = () => {
          record.disconnected = true;
          disconnect();
        };
        const unobserve = observer.unobserve.bind(observer);
        observer.unobserve = (target) => {
          record.released.push(target);
          unobserve(target);
        };
        made.push(record);
        return observer;
      } as never);
    });
    const frames = async (done: () => boolean) => {
      for (let frame = 0; frame < 60 && !done(); frame++)
        await new Promise((next) => requestAnimationFrame(next));
    };

    it('watches every slot in a scroll box with one observer', async () => {
      const f = TestBed.createComponent(ListHostComponent);
      f.detectChanges();
      const el = f.nativeElement as HTMLElement;
      await frames(() => !el.querySelector('.slot-2 span'));
      expect(made.length).toBe(1);
      expect(el.querySelector('.slot-0 span')?.textContent).toBe('Card 0');
      expect(el.querySelector('.slot-2 span')).toBeNull();
      f.destroy();
    });

    it('keeps drawing the other slots after one slot goes, and reuses the observer', async () => {
      const f = TestBed.createComponent(ListHostComponent);
      f.detectChanges();
      const el = f.nativeElement as HTMLElement;
      await frames(() => !el.querySelector('.slot-2 span'));
      const gone = el.querySelector('.slot-1')!;
      f.componentInstance.cards = [0, 2, 3];
      f.detectChanges();
      // The observer no longer holds the removed slot's element.
      expect(made[0].released).toEqual([gone]);
      el.querySelector<HTMLElement>('.box')!.scrollTop = 99999;
      await frames(() => !!el.querySelector('.slot-3 span'));
      expect(el.querySelector('.slot-3 span')?.textContent).toBe('Card 3');
      expect(made.length).toBe(1);
      expect(made[0].disconnected).toBeFalse();
      f.destroy();
    });

    it('gives each scroll box its own observer and lets go of one box alone', async () => {
      const f = TestBed.createComponent(TwoBoxHostComponent);
      f.detectChanges();
      const el = f.nativeElement as HTMLElement;
      const [a, b] = [el.querySelector('.a')!, el.querySelector('.b')!];
      await frames(() => !a.querySelector('.slot-2 span') && !b.querySelector('.slot-2 span'));
      expect(made.map((m) => m.observer.root)).toEqual([a, b]);
      // Scrolling one box draws its own far slots and leaves the other box's released.
      b.scrollTop = 99999;
      await frames(() => !!b.querySelector('.slot-3 span'));
      expect(b.querySelector('.slot-3 span')?.textContent).toBe('Card 3');
      expect(a.querySelector('.slot-3 span')).toBeNull();
      f.componentInstance.showA = false;
      f.detectChanges();
      expect(made.map((m) => m.disconnected)).toEqual([true, false]);
      f.destroy();
      expect(made[1].disconnected).toBeTrue();
    });

    it('lets go of a scroll box when its last slot goes', () => {
      const first = TestBed.createComponent(HostComponent);
      first.detectChanges();
      first.destroy();
      expect(made[0].disconnected).toBeTrue();
      const second = TestBed.createComponent(HostComponent);
      second.detectChanges();
      expect(made.length).toBe(2);
      second.destroy();
    });
  });
});
// Four 500 px slots in a 300 px scroll box: slots 0 and 1 sit inside the box and its 500 px
// margin, 2 and 3 sit past it until the box is scrolled to the bottom.
@Component({
  standalone: true,
  imports: [VirtualContentDirective, NgFor],
  template: `
    <div class="box" style="height: 300px; overflow: auto">
      <div *ngFor="let card of cards" [class]="'slot-' + card" style="height: 500px">
        <span *appVirtualContent>Card {{ card }}</span>
      </div>
    </div>
  `,
})
class ListHostComponent {
  cards = [0, 1, 2, 3];
}
// Two grids on one page, each in its own 300 px scroll box with the same four slots.
@Component({
  standalone: true,
  imports: [VirtualContentDirective, NgFor, NgIf],
  template: `
    <div *ngIf="showA" class="a" style="height: 300px; overflow: auto">
      <div *ngFor="let card of cards" [class]="'slot-' + card" style="height: 500px">
        <span *appVirtualContent>Card {{ card }}</span>
      </div>
    </div>
    <div class="b" style="height: 300px; overflow: auto">
      <div *ngFor="let card of cards" [class]="'slot-' + card" style="height: 500px">
        <span *appVirtualContent>Card {{ card }}</span>
      </div>
    </div>
  `,
})
class TwoBoxHostComponent {
  cards = [0, 1, 2, 3];
  showA = true;
}
