import {
  Component,
  ElementRef,
  Injector,
  NgZone,
  Renderer2,
  RendererFactory2,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ScrollEdgesDirective } from './scroll-edges.directive';

@Component({
  standalone: true,
  imports: [ScrollEdgesDirective],
  template: `
    <div class="strip" appScrollEdges style="width: 120px; overflow-x: auto; scrollbar-width: none">
      <div class="content" [style.width.px]="width" style="height: 20px"></div>
      <div class="later" [style.width.px]="laterWidth" style="height: 20px"></div>
    </div>
  `,
})
class HostComponent {
  width = 400;
  /** A later child: content a layout pass can resize without touching the first child. */
  laterWidth = 0;
}

/**
 * The element has no geometry until it is in the document, and the directive learns its
 * real size from a ResizeObserver — which is exactly the case it exists for, since a strip
 * is never its final width on first paint. So these wait for that observation rather than
 * asserting into an unlaid-out box.
 */
async function mount(width: number, laterWidth = 0) {
  const fixture = TestBed.createComponent(HostComponent);
  fixture.componentInstance.width = width;
  fixture.componentInstance.laterWidth = laterWidth;
  document.body.appendChild(fixture.nativeElement);
  fixture.detectChanges();
  await new Promise((resolve) => setTimeout(resolve, 50));
  const el = fixture.nativeElement.querySelector('.strip') as HTMLElement;
  return { fixture, el, done: () => document.body.removeChild(fixture.nativeElement) };
}

/** Re-reads after a programmatic scroll, which fires no event in some engines. */
function scrollTo(el: HTMLElement, left: number) {
  el.scrollLeft = left;
  el.dispatchEvent(new Event('scroll'));
}

/**
 * Focus landing on an element, as the directive hears it. Dispatched rather than `focus()`: a
 * runner window without the system focus (Stryker's parallel browsers) fires no focus events.
 */
function focusIn(el: HTMLElement) {
  el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
}

describe('ScrollEdgesDirective', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [HostComponent] }));

  it('marks the top and bottom edges while rows are hidden past them', async () => {
    const el = document.createElement('div');
    el.style.cssText = 'height: 50px; overflow-y: auto';
    el.innerHTML = '<div style="height: 200px"></div>';
    document.body.appendChild(el);
    const injector = Injector.create({
      parent: TestBed.inject(Injector),
      providers: [
        { provide: ElementRef, useValue: new ElementRef(el) },
        {
          provide: Renderer2,
          useFactory: () => TestBed.inject(RendererFactory2).createRenderer(null, null),
        },
        { provide: NgZone, useValue: TestBed.inject(NgZone) },
        { provide: ScrollEdgesDirective, useClass: ScrollEdgesDirective, deps: [] },
      ],
    });
    const directive = injector.get(ScrollEdgesDirective);
    const edges = (top: number) => {
      el.scrollTop = top;
      el.dispatchEvent(new Event('scroll'));
      return [el.classList.contains('can-scroll-up'), el.classList.contains('can-scroll-down')];
    };
    expect(edges(0)).toEqual([false, true]);
    expect(edges(75)).toEqual([true, true]);
    expect(edges(150)).toEqual([true, false]);
    // A fraction of a pixel at either end is not a hidden row.
    expect(edges(2)).toEqual([false, true]);
    expect(edges(148)).toEqual([true, false]);
    directive.ngOnDestroy();
    el.remove();
  });

  it('marks the right edge while there is content past it', async () => {
    const { el, done } = await mount(400);
    expect(el.classList.contains('can-scroll-right')).toBeTrue();
    expect(el.classList.contains('can-scroll-left')).withContext('at the start').toBeFalse();
    done();
  });

  it('marks both edges in the middle and only the left at the end', async () => {
    const { el, done } = await mount(400);

    scrollTo(el, 100);
    expect(el.classList.contains('can-scroll-left')).toBeTrue();
    expect(el.classList.contains('can-scroll-right')).toBeTrue();

    scrollTo(el, el.scrollWidth - el.clientWidth);
    expect(el.classList.contains('can-scroll-left')).toBeTrue();
    expect(el.classList.contains('can-scroll-right'))
      .withContext('nothing past the right edge at the end')
      .toBeFalse();

    done();
  });

  it('marks neither edge when the content fits', async () => {
    // The fade is the whole point of the directive, and a fade over an edge with nothing
    // past it dims content for no reason.
    const { el, done } = await mount(60);
    expect(el.classList.contains('can-scroll-left')).toBeFalse();
    expect(el.classList.contains('can-scroll-right')).toBeFalse();
    done();
  });

  it('drops the right edge when a later child shrinks and the host and first child keep their size', async () => {
    // MtgEngine#642: the overflow comes from content the old observer never watched, so
    // nothing re-measured once it shrank.
    const { fixture, el, done } = await mount(60, 400);
    expect(el.classList.contains('can-scroll-right')).withContext('overflowing').toBeTrue();

    fixture.componentInstance.laterWidth = 0;
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(el.scrollWidth)
      .withContext('the box no longer overflows')
      .toBeLessThanOrEqual(el.clientWidth);
    expect(el.classList.contains('can-scroll-right')).toBeFalse();
    done();
  });

  it('marks the right edge when a later child grows past the box', async () => {
    const { fixture, el, done } = await mount(60, 0);
    expect(el.classList.contains('can-scroll-right')).toBeFalse();

    fixture.componentInstance.laterWidth = 400;
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(el.classList.contains('can-scroll-right')).toBeTrue();
    done();
  });

  it('drops the right edge when the child that overflowed is removed', async () => {
    // Removing a child resizes none of the boxes still being watched.
    const { el, done } = await mount(60, 400);
    expect(el.classList.contains('can-scroll-right')).withContext('overflowing').toBeTrue();

    el.querySelector('.later')!.remove();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(el.classList.contains('can-scroll-right')).toBeFalse();
    done();
  });

  describe('what it keeps watching', () => {
    // The browser's observer is the boundary here: this one records what it is asked to
    // watch, so a spec can see what the directive still holds on to.
    const Real = window.ResizeObserver;
    const watched = new Set<Element>();
    beforeEach(() => {
      watched.clear();
      window.ResizeObserver = class extends Real {
        override observe(target: Element, options?: ResizeObserverOptions) {
          watched.add(target);
          super.observe(target, options);
        }
        override unobserve(target: Element) {
          watched.delete(target);
          super.unobserve(target);
        }
      };
    });
    afterEach(() => (window.ResizeObserver = Real));

    it('lets go of a child once it has left, and keeps the box and the children still in it', async () => {
      // A view switch replaces the board's whole subtree; an observer that still watched the
      // old one would keep it in memory for as long as the page stays open.
      const { el, done } = await mount(60, 400);
      const later = el.querySelector('.later')!;
      expect(watched.has(later)).withContext('watched while it is a child').toBeTrue();

      later.remove();
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(watched.has(later)).withContext('the removed child').toBeFalse();
      expect(watched.has(el)).withContext('the box').toBeTrue();
      expect(watched.has(el.querySelector('.content')!))
        .withContext('the child that stayed')
        .toBeTrue();
      done();
    });
  });

  describe('on an element that already has its children', () => {
    // Angular makes the directive before the host's children, but one can be attached to a
    // box that is already full, and then the first look has to find the children itself.
    function strip() {
      const el = document.createElement('div');
      el.style.cssText = 'width: 120px; overflow-x: auto; scrollbar-width: none';
      el.innerHTML =
        '<div style="height: 20px; width: 60px"></div><div style="height: 20px; width: 400px"></div>';
      document.body.appendChild(el);
      const injector = Injector.create({
        parent: TestBed.inject(Injector),
        providers: [
          { provide: ElementRef, useValue: new ElementRef(el) },
          {
            provide: Renderer2,
            useFactory: () => TestBed.inject(RendererFactory2).createRenderer(null, null),
          },
          { provide: NgZone, useValue: TestBed.inject(NgZone) },
          { provide: ScrollEdgesDirective, useClass: ScrollEdgesDirective, deps: [] },
        ],
      });
      return { el, directive: injector.get(ScrollEdgesDirective) };
    }

    it('watches those children for a later shrink', async () => {
      const { el, directive } = strip();
      expect(el.classList.contains('can-scroll-right')).withContext('overflowing').toBeTrue();
      await new Promise((resolve) => setTimeout(resolve, 50));

      (el.lastElementChild as HTMLElement).style.width = '0';
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(el.classList.contains('can-scroll-right')).toBeFalse();
      directive.ngOnDestroy();
      el.remove();
    });

    it('drops the right edge when the box itself grows to fit its content', async () => {
      // A rotated phone: the content keeps its size and only the box around it changes.
      const { el, directive } = strip();
      expect(el.classList.contains('can-scroll-right')).withContext('overflowing').toBeTrue();
      await new Promise((resolve) => setTimeout(resolve, 50));

      el.style.width = '500px';
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(el.classList.contains('can-scroll-right')).toBeFalse();
      directive.ngOnDestroy();
      el.remove();
    });

    it('leaves focus to the browser unless asked to follow it', () => {
      // The deck's free board and the card modal's name pan too, and never asked.
      const { el, directive } = strip();
      const wide = el.lastElementChild as HTMLElement;

      focusIn(wide);

      expect(el.scrollLeft).toBe(0);
      directive.ngOnDestroy();
      el.remove();
    });

    it('stops following focus once destroyed', () => {
      const { el, directive } = strip();
      const wide = el.lastElementChild as HTMLElement;
      directive.scrollEdgesFollowFocus = true;
      directive.ngOnDestroy();

      focusIn(wide);

      expect(el.scrollLeft).toBe(0);
      el.remove();
    });

    it('stops measuring once destroyed', async () => {
      const { el, directive } = strip();
      (el.lastElementChild as HTMLElement).style.width = '0';
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(el.classList.contains('can-scroll-right')).withContext('fits').toBeFalse();

      directive.ngOnDestroy();
      (el.lastElementChild as HTMLElement).style.width = '400px';
      el.insertAdjacentHTML('beforeend', '<div style="height: 20px"></div>');
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(el.classList.contains('can-scroll-right')).toBeFalse();
      el.remove();
    });
  });

  // A strip of controls: its chosen item in view when it opens, and the item focus lands on
  // clear of the fade (MtgEngine#654, #680). Eight 80 px chips in a 120 px strip: the first shows
  // whole and the second half, the case Chrome's own focus scrolling leaves alone.
  describe('a strip of controls', () => {
    @Component({
      standalone: true,
      imports: [ScrollEdgesDirective],
      template: `
        <div
          class="strip"
          appScrollEdges
          [scrollEdgesChosen]="chosen"
          [scrollEdgesFollowFocus]="follow"
          style="display: flex; width: 120px; overflow-x: auto; scrollbar-width: none"
        >
          @for (i of chips; track i) {
            <button [class.on]="i === on" style="flex: none; width: 80px; padding: 0; border: 0">
              {{ i }}
            </button>
          }
        </div>
      `,
    })
    class ChipsComponent {
      readonly chips = [0, 1, 2, 3, 4, 5, 6, 7];
      chosen: string | null = '.on';
      follow = false;
      on = -1;
    }

    async function chips(set: Partial<ChipsComponent>) {
      const fixture = TestBed.createComponent(ChipsComponent);
      Object.assign(fixture.componentInstance, set);
      document.body.appendChild(fixture.nativeElement);
      fixture.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 50));
      const el = fixture.nativeElement.querySelector('.strip') as HTMLElement;
      const buttons = Array.from(el.querySelectorAll('button'));
      return { fixture, el, buttons, done: () => document.body.removeChild(fixture.nativeElement) };
    }

    /** px between a chip's centre and the strip's, as drawn. */
    const offCentre = (el: HTMLElement, chip: HTMLElement) => {
      const [s, c] = [el.getBoundingClientRect(), chip.getBoundingClientRect()];
      return c.left + c.width / 2 - (s.left + s.width / 2);
    };

    for (const type of ['pointerdown', 'mousedown']) {
      it(`keeps a half-shown chip under a ${type} and still centres keyboard focus`, async () => {
        const { el, buttons, done } = await chips({ follow: true });
        const label = buttons[1].appendChild(document.createElement('span'));
        scrollTo(el, 10);
        // A tap can send a compatibility mousedown after pointerup. Focus lands on
        // the button even when the press was on its label.
        label.dispatchEvent(new MouseEvent(type, { bubbles: true }));
        focusIn(buttons[1]);
        expect(el.scrollLeft).withContext('before release').toBe(10);

        buttons[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        focusIn(buttons[2]);
        expect(offCentre(el, buttons[2])).withContext('Tab').toBeCloseTo(0, 0);

        await new Promise((resolve) => setTimeout(resolve));
        focusIn(buttons[1]);
        expect(offCentre(el, buttons[1])).withContext('later focus').toBeCloseTo(0, 0);
        done();
      });
    }

    it('centres a half-shown chip even when focus follows a wheel event', async () => {
      const { el, buttons, done } = await chips({ follow: true });

      buttons[1].dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
      focusIn(buttons[1]);

      expect(el.scrollLeft).withContext('panned').toBeGreaterThan(0);
      expect(offCentre(el, buttons[1])).toBeCloseTo(0, 0);
      done();
    });

    it('centres a focused chip in a dialog that is still zooming in', async () => {
      // A dialog opens with a scale transform, and focus can land on a chip before it ends:
      // scrollLeft counts the strip's own pixels, not the drawn ones.
      const { fixture, el, buttons, done } = await chips({ follow: true });
      (fixture.nativeElement as HTMLElement).style.cssText =
        'display: block; transform: scale(0.5); transform-origin: 0 0';

      focusIn(buttons[2]);

      // Chip 2 spans 160-240 of the strip's own 120 px window: centred, it sits at 140.
      expect(el.scrollLeft).toBeCloseTo(140, 0);
      done();
    });

    it('leaves the strip where it is on focus unless asked to follow it', async () => {
      const { el, buttons, done } = await chips({ follow: false });

      focusIn(buttons[1]);

      expect(el.scrollLeft).toBe(0);
      done();
    });

    it('opens on its chosen chip, centred', async () => {
      const { el, buttons, done } = await chips({ on: 5 });

      expect(offCentre(el, buttons[5])).toBeCloseTo(0, 0);
      done();
    });

    it('opens at the start when nothing matches the chosen selector', async () => {
      const { el, done } = await chips({ on: -1 });

      expect(el.scrollLeft).toBe(0);
      done();
    });

    /** A resize, which re-measures, as the fonts landing or a larger text size do. */
    async function resize(el: HTMLElement, width: number) {
      el.style.width = `${width}px`;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    it('keeps its chosen chip centred while the strip changes size', async () => {
      const { el, buttons, done } = await chips({ on: 5 });

      await resize(el, 200);

      expect(offCentre(el, buttons[5])).toBeCloseTo(0, 0);
      done();
    });

    for (const type of ['touchstart', 'wheel', 'pointerdown', 'focusin']) {
      it(`leaves the strip where the reader put it after a ${type}`, async () => {
        const { el, done } = await chips({ on: 5 });
        el.dispatchEvent(new Event(type, { bubbles: true }));
        scrollTo(el, 40);

        await resize(el, 200);

        expect(el.scrollLeft).toBe(40);
        done();
      });
    }

    it('leaves a scroll it did not cause where it is, with no touch, wheel or press first', async () => {
      // A screen reader stepping through the strip, find-in-page or scrollIntoView moves it
      // with no event the directive hears: only a resize brings the chosen chip back.
      const { el, done } = await chips({ on: 5 });
      scrollTo(el, 40);

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(el.scrollLeft).toBe(40);
      done();
    });
  });
});

@Component({
  standalone: true,
  imports: [ScrollEdgesDirective],
  template: `
    <div
      class="strip"
      appScrollEdges
      scrollEdgesFollowAdd
      style="display: flex; width: 120px; overflow-x: auto; scrollbar-width: none"
    >
      @for (chip of chips; track chip) {
        <button type="button" style="flex: 0 0 80px; height: 20px">{{ chip }}</button>
      }
    </div>
  `,
})
class GrowingComponent {
  chips = [1, 2, 3, 4];
}

describe('ScrollEdgesDirective following added controls', () => {
  it('opens at the start with the controls already there, then reveals one added later', async () => {
    const fixture = TestBed.createComponent(GrowingComponent);
    document.body.appendChild(fixture.nativeElement);
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
    fixture.detectChanges();
    await settle();
    const el = fixture.nativeElement.querySelector('.strip') as HTMLElement;
    expect(el.scrollLeft).withContext('first render').toBe(0);

    fixture.componentInstance.chips.push(5);
    fixture.detectChanges();
    await settle();

    const added = el.querySelectorAll('button')[4].getBoundingClientRect();
    const strip = el.getBoundingClientRect();
    expect(added.left).toBeGreaterThanOrEqual(strip.left);
    expect(added.right).toBeLessThanOrEqual(strip.right);
    fixture.nativeElement.remove();
  });
});
