import { Component, NgZone } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { InViewDirective } from './in-view.directive';

/** A 100 px scroller holding a 50 px target under 200 px of filler. */
@Component({
  standalone: true,
  imports: [InViewDirective],
  template: `
    <div class="root" style="height: 100px; overflow-y: auto">
      <div style="height: 200px"></div>
      <div class="target" style="height: 50px" appInView (inViewChange)="seen.push($event)"></div>
      <div style="height: 200px"></div>
    </div>
  `,
})
class HostComponent {
  seen: boolean[] = [];
}

/** The same scroller, the target counted in view from half of it. */
@Component({
  standalone: true,
  imports: [InViewDirective],
  template: `
    <div class="root" style="height: 100px; overflow-y: auto">
      <div style="height: 200px"></div>
      <div
        style="height: 50px"
        appInView
        [inViewRatio]="0.5"
        (inViewChange)="seen.push($event)"
      ></div>
      <div style="height: 200px"></div>
    </div>
  `,
})
class HalfHostComponent {
  seen: boolean[] = [];
}

describe('InViewDirective', () => {
  let fixture: ComponentFixture<{ seen: boolean[] }>;
  let root: HTMLElement;

  /** Two frames: the observer reports in the rendering step after a change. */
  const frames = () =>
    new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );

  async function scrollTo(top: number) {
    root.scrollTop = top;
    await frames();
    await frames();
  }

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent);
    fixture.autoDetectChanges();
    document.body.appendChild(fixture.nativeElement);
    root = fixture.nativeElement.querySelector('.root');
    await frames();
    await frames();
  });

  afterEach(() => fixture.destroy());

  it('reports out of view first, then in view once the target is scrolled into its root', async () => {
    expect(fixture.componentInstance.seen).toEqual([false]);
    await scrollTo(150);
    expect(fixture.componentInstance.seen).toEqual([false, true]);
  });

  it('counts a target with one pixel inside the root as in view', async () => {
    await scrollTo(101); // the target's top edge (200) sits 1 px above the root's bottom (201)
    expect(fixture.componentInstance.seen).toEqual([false, true]);
  });

  it('reports a change only: scrolling within the view emits nothing more', async () => {
    await scrollTo(150);
    await scrollTo(160);
    await scrollTo(170);
    expect(fixture.componentInstance.seen).toEqual([false, true]);
    await scrollTo(400);
    expect(fixture.componentInstance.seen).toEqual([false, true, false]);
  });

  it('with a ratio, says out of view once less than that share is on screen', async () => {
    fixture.destroy();
    const half = TestBed.createComponent(HalfHostComponent);
    fixture = half;
    half.autoDetectChanges();
    document.body.appendChild(half.nativeElement);
    root = half.nativeElement.querySelector('.root');
    await frames();
    await scrollTo(150);
    await scrollTo(230); // 20 of 50 px still in view
    expect(half.componentInstance.seen).toEqual([false, true, false]);
    await scrollTo(220); // 30 of 50 px
    expect(half.componentInstance.seen).toEqual([false, true, false, true]);
  });

  it('stops watching its element when destroyed', () => {
    // The browser's observer is the boundary: a stand-in records what is being watched.
    const watching = new Set<Element>();
    class StandIn {
      observe = (el: Element) => watching.add(el);
      disconnect = () => watching.clear();
    }
    const real = window.IntersectionObserver;
    window.IntersectionObserver = StandIn as unknown as typeof IntersectionObserver;
    try {
      const watched = TestBed.createComponent(HostComponent);
      watched.detectChanges();
      expect([...watching]).toEqual([watched.nativeElement.querySelector('.target')]);
      watched.destroy();
      expect(watching.size).toBe(0);
    } finally {
      window.IntersectionObserver = real;
    }
  });

  it("emits inside Angular's zone, so an OnPush parent can mark itself for check", async () => {
    const zones: boolean[] = [];
    fixture.componentInstance.seen = {
      push: () => zones.push(NgZone.isInAngularZone()),
    } as unknown as boolean[];
    await scrollTo(150);
    expect(zones).toEqual([true]);
  });
});
