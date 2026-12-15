import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ToastFootprint, ToastService } from '../services/toast.service';
import {
  ClearOfToastsDirective,
  boundedLift,
  liftClearOfToasts,
} from './clear-of-toasts.directive';

const box = (left: number, top: number, right: number, bottom: number): ToastFootprint => ({
  left,
  top,
  right,
  bottom,
});

describe('liftClearOfToasts', () => {
  const content = box(64, 400, 311, 580);

  it('does not move content when no toast is up', () => {
    expect(liftClearOfToasts(content, null)).toBe(0);
  });

  it('lifts content that ends below the top of a toast it shares columns with, plus a gap', () => {
    expect(liftClearOfToasts(content, box(224, 501, 359, 537), 8)).toBe(580 - 501 + 8);
  });

  it('leaves content alone that already ends above the toast', () => {
    expect(liftClearOfToasts(content, box(224, 581, 359, 617))).toBe(0);
    expect(liftClearOfToasts(content, box(224, 580, 359, 617))).toBe(0);
  });

  it('leaves content alone when the toast is off to the side of it', () => {
    expect(liftClearOfToasts(content, box(984, 501, 1264, 537))).toBe(0);
    expect(liftClearOfToasts(content, box(311, 501, 400, 537))).toBe(0);
    expect(liftClearOfToasts(content, box(0, 501, 64, 537))).toBe(0);
    expect(liftClearOfToasts(content, box(0, 501, 30, 537))).toBe(0);
  });

  it('rounds up, so a fraction of a pixel never leaves a toast touching the text', () => {
    expect(liftClearOfToasts(box(0, 0, 10, 100.2), box(0, 100, 10, 140), 0)).toBe(1);
  });
});

describe('boundedLift', () => {
  it('keeps a lift that fits in the room above the content', () => {
    expect(boundedLift(30, 40)).toBe(30);
    expect(boundedLift(40, 40)).toBe(40);
  });

  it('stops at the room above the content, rounded down so it never crosses the edge', () => {
    expect(boundedLift(68, 40)).toBe(40);
    expect(boundedLift(68, 40.7)).toBe(40);
  });

  it('never moves content down when there is no room above it', () => {
    expect(boundedLift(68, -5)).toBe(0);
  });
});

@Component({
  standalone: true,
  imports: [ClearOfToastsDirective],
  template: `<div id="panel" appClearOfToasts style="width: 200px; padding: 40px 0">
    <p id="text" style="margin: 0; height: 100px">Your collections didn't load</p>
  </div>`,
})
class PanelHostComponent {}

// Children of different widths: only the widest reaches the toast's column, and only the
// lowest decides how far the panel must rise.
@Component({
  standalone: true,
  imports: [ClearOfToastsDirective],
  template: `<div id="panel" appClearOfToasts style="width: 300px; padding: 80px 0">
    <i id="icon" style="display: block; width: 50px; height: 20px"></i>
    <p id="wide" style="margin: 0 0 0 20px; width: 200px; height: 30px"></p>
    <b id="low" style="display: block; margin-left: 100px; width: 60px; height: 40px"></b>
  </div>`,
})
class UnevenPanelHostComponent {}

@Component({
  standalone: true,
  imports: [ClearOfToastsDirective],
  template: `<div appClearOfToasts></div>`,
})
class EmptyPanelHostComponent {}

// The panel inside a scrolling page, as the collections list is.
@Component({
  standalone: true,
  imports: [ClearOfToastsDirective],
  template: `<div id="scroller" style="height: 300px; overflow: auto">
    <div id="panel" appClearOfToasts style="width: 200px; padding: 40px 0">
      <p id="text" style="margin: 0; height: 100px">Your collections didn't load</p>
    </div>
    <div style="height: 600px"></div>
  </div>`,
})
class ScrolledPanelHostComponent {}

describe('ClearOfToastsDirective', () => {
  it('reads the widest child for columns and the lowest for how far to rise', () => {
    const fixture = TestBed.createComponent(UnevenPanelHostComponent);
    const toasts = TestBed.inject(ToastService);
    fixture.detectChanges();
    TestBed.flushEffects();
    const el: HTMLElement = fixture.nativeElement;
    const wide = el.querySelector('#wide')!.getBoundingClientRect();
    const low = el.querySelector('#low')!.getBoundingClientRect();
    // A stack that starts to the right of the narrow children but inside the wide one.
    const toastTop = low.bottom - 25;
    toasts.footprint.set(box(wide.right - 10, toastTop, wide.right + 100, low.bottom + 20));
    TestBed.flushEffects();
    expect(el.querySelector('#low')!.getBoundingClientRect().bottom).toBeCloseTo(toastTop - 8, 0);

    // A stack that moves while the panel is already lifted is measured from where the panel
    // rests, not from where it was pushed to.
    toasts.footprint.set(box(wide.right - 10, toastTop - 30, wide.right + 100, low.bottom + 20));
    TestBed.flushEffects();
    expect(el.querySelector('#low')!.getBoundingClientRect().bottom).toBeCloseTo(
      toastTop - 30 - 8,
      0,
    );
    fixture.destroy();
  });

  it('counts the leftmost child as the left edge of the content', () => {
    const fixture = TestBed.createComponent(UnevenPanelHostComponent);
    const toasts = TestBed.inject(ToastService);
    fixture.detectChanges();
    TestBed.flushEffects();
    const el: HTMLElement = fixture.nativeElement;
    const icon = el.querySelector('#icon')!.getBoundingClientRect();
    const low = el.querySelector('#low')!.getBoundingClientRect();
    // Over the icon's column only: left of the wide text's right edge, right of nothing else.
    toasts.footprint.set(box(icon.left - 30, low.bottom - 10, icon.left + 5, low.bottom + 20));
    TestBed.flushEffects();
    expect(el.querySelector('#low')!.getBoundingClientRect().bottom).toBeLessThan(low.bottom);
    fixture.destroy();
  });

  it('stops following the page once it is destroyed', async () => {
    const fixture = TestBed.createComponent(PanelHostComponent);
    const toasts = TestBed.inject(ToastService);
    fixture.detectChanges();
    TestBed.flushEffects();
    const panel: HTMLElement = fixture.nativeElement.querySelector('#panel');
    const text: HTMLElement = panel.querySelector('#text')!;
    const top = text.getBoundingClientRect().top;
    toasts.footprint.set(box(0, top + 150, 5000, top + 200));
    TestBed.flushEffects();
    fixture.nativeElement.removeChild(panel);
    fixture.destroy();
    document.body.appendChild(panel);

    text.style.height = '160px';
    await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => requestAnimationFrame(r));
    expect(panel.style.translate).toBe('');
    panel.remove();
  });

  it('does nothing for an element with no content', () => {
    const fixture = TestBed.createComponent(EmptyPanelHostComponent);
    TestBed.inject(ToastService).footprint.set(box(0, 0, 5000, 5000));
    fixture.detectChanges();
    TestBed.flushEffects();
    expect((fixture.nativeElement.firstElementChild as HTMLElement).style.translate).toBe('');
    fixture.destroy();
  });

  it('follows the content when it grows under a stack that has not moved', async () => {
    const fixture = TestBed.createComponent(PanelHostComponent);
    const toasts = TestBed.inject(ToastService);
    fixture.detectChanges();
    TestBed.flushEffects();
    const text: HTMLElement = fixture.nativeElement.querySelector('#text');
    const top = text.getBoundingClientRect().top;
    toasts.footprint.set(box(0, top + 150, 5000, top + 200));
    TestBed.flushEffects();
    expect(text.getBoundingClientRect().top).toBe(top);

    text.style.height = '160px';
    await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => requestAnimationFrame(r));
    expect(text.getBoundingClientRect().bottom).toBeCloseTo(top + 150 - 8, 0);
    fixture.destroy();
  });

  it('lifts the panel’s content above the toast stack and puts it back when the stack empties', async () => {
    const fixture = TestBed.createComponent(PanelHostComponent);
    const toasts = TestBed.inject(ToastService);
    fixture.detectChanges();
    TestBed.flushEffects();
    const panel: HTMLElement = fixture.nativeElement.querySelector('#panel');
    const text: HTMLElement = fixture.nativeElement.querySelector('#text');
    const resting = text.getBoundingClientRect();

    toasts.footprint.set(box(resting.left, resting.top + 80, resting.right, resting.top + 130));
    TestBed.flushEffects();
    const lifted = text.getBoundingClientRect();
    expect(lifted.bottom).toBeLessThanOrEqual(resting.top + 80 - 8 + 1);
    expect(lifted.bottom).toBeGreaterThan(resting.top + 80 - 8 - 1);
    expect(panel.style.translate).not.toBe('');

    toasts.footprint.set(null);
    TestBed.flushEffects();
    expect(text.getBoundingClientRect().top).toBe(resting.top);
    expect(panel.style.translate).toBe('');
    fixture.destroy();
  });

  it('never lifts the content above the top edge of its own element, however tall the stack', () => {
    const fixture = TestBed.createComponent(PanelHostComponent);
    const toasts = TestBed.inject(ToastService);
    fixture.detectChanges();
    TestBed.flushEffects();
    const panel: HTMLElement = fixture.nativeElement.querySelector('#panel');
    const text: HTMLElement = fixture.nativeElement.querySelector('#text');
    const panelTop = panel.getBoundingClientRect().top;
    const resting = text.getBoundingClientRect();

    // Clearing this stack would take 68 px; the panel has 40 px of padding above the text.
    toasts.footprint.set(box(resting.left, resting.top + 40, resting.right, resting.top + 400));
    TestBed.flushEffects();
    expect(text.getBoundingClientRect().top).toBeCloseTo(panelTop, 0);
    expect(panel.style.translate).toBe('0px -40px');
    fixture.destroy();
  });

  it('measures again after the page scrolls, and settles back once the content is clear', async () => {
    const fixture = TestBed.createComponent(ScrolledPanelHostComponent);
    const toasts = TestBed.inject(ToastService);
    fixture.detectChanges();
    TestBed.flushEffects();
    const scroller: HTMLElement = fixture.nativeElement.querySelector('#scroller');
    const panel: HTMLElement = fixture.nativeElement.querySelector('#panel');
    const text: HTMLElement = fixture.nativeElement.querySelector('#text');
    const resting = text.getBoundingClientRect();
    toasts.footprint.set(
      box(resting.left, resting.bottom - 20, resting.right, resting.bottom + 30),
    );
    TestBed.flushEffects();
    expect(panel.style.translate).toBe('0px -28px');

    // Scrolled up 10 px: still under the stack, by 10 px less.
    scroller.scrollTop = 10;
    scroller.dispatchEvent(new Event('scroll'));
    await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => requestAnimationFrame(r));
    expect(panel.style.translate).toBe('0px -18px');

    // Scrolled past the stack: nothing left to clear.
    scroller.scrollTop = 100;
    scroller.dispatchEvent(new Event('scroll'));
    await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => requestAnimationFrame(r));
    expect(panel.style.translate).toBe('');

    // Once destroyed it stops following, a scroll already waiting for its frame included.
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new Event('scroll'));
    await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => requestAnimationFrame(r));
    expect(panel.style.translate).toBe('0px -28px');
    fixture.nativeElement.removeChild(scroller);
    document.body.appendChild(scroller);
    scroller.scrollTop = 100;
    scroller.dispatchEvent(new Event('scroll'));
    fixture.destroy();
    for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
    expect(panel.style.translate).toBe('0px -28px');
    scroller.remove();

    // And a scroll after it is gone, with no frame pending, is not heard at all.
    const second = TestBed.createComponent(ScrolledPanelHostComponent);
    second.detectChanges();
    TestBed.flushEffects();
    const scroller2: HTMLElement = second.nativeElement.querySelector('#scroller');
    const panel2: HTMLElement = second.nativeElement.querySelector('#panel');
    expect(panel2.style.translate).toBe('0px -28px');
    second.nativeElement.removeChild(scroller2);
    document.body.appendChild(scroller2);
    second.destroy();
    scroller2.scrollTop = 100;
    scroller2.dispatchEvent(new Event('scroll'));
    for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
    expect(panel2.style.translate).toBe('0px -28px');
    scroller2.remove();
  });

  it('counts the room from the highest child, not the lowest', () => {
    const fixture = TestBed.createComponent(UnevenPanelHostComponent);
    const toasts = TestBed.inject(ToastService);
    fixture.detectChanges();
    TestBed.flushEffects();
    const panel: HTMLElement = fixture.nativeElement.querySelector('#panel');
    const low = panel.querySelector('#low')!.getBoundingClientRect();
    // Clearing this would take 108 px; only the 80 px above the icon is free.
    toasts.footprint.set(box(0, low.bottom - 100, 5000, low.bottom + 20));
    TestBed.flushEffects();
    expect(panel.style.translate).toBe('0px -80px');
    fixture.destroy();
  });
});
