import { Component, NgZone } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { InViewDirective } from './in-view.directive';

/** A 100 px scroller holding a 50 px target under 200 px of filler. */
@Component({
  standalone: true,
  imports: [InViewDirective],
  template: `
    <div #root class="root" style="height: 100px; overflow-y: auto">
      <div style="height: 200px"></div>
      <div
        class="target"
        style="height: 50px"
        appInView
        [inViewRoot]="root"
        (inViewChange)="seen.push($event)"
      ></div>
      <div style="height: 200px"></div>
    </div>
  `,
})
class HostComponent {
  seen: boolean[] = [];
}

describe('InViewDirective', () => {
  let fixture: ComponentFixture<HostComponent>;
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

  it('stops reporting once destroyed', async () => {
    await scrollTo(150);
    const seen = fixture.componentInstance.seen;
    fixture.destroy(); // takes the target out of the page, which a live observer reports
    await frames();
    await frames();
    expect(seen).toEqual([false, true]);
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
