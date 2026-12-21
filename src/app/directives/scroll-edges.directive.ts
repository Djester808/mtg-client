import { Directive, ElementRef, NgZone, OnDestroy, Renderer2, inject } from '@angular/core';

/**
 * Marks a horizontal scroller with `can-scroll-left` / `can-scroll-right` while there is
 * content past that edge, so a stylesheet can fade it.
 *
 * A strip sliced flat at the screen edge reads as a broken layout, not as a scroller —
 * that was the finding on the community tab bar, and it is the same finding on the deck's
 * free-arrange board, which pans 2104px inside a 369px window with nothing to say so. The
 * fade is the whole affordance, so it belongs somewhere both can reach rather than being
 * written a second time.
 *
 * Classes go on directly rather than through host bindings: the listener runs outside
 * Angular (scroll fires at frame rate) and this way a swipe costs no change detection at
 * all, only the two class writes on the frames where an edge actually flips.
 */
@Directive({
  selector: '[appScrollEdges]',
  standalone: true,
})
export class ScrollEdgesDirective implements OnDestroy {
  private readonly host = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
  private readonly zone = inject(NgZone);
  private readonly renderer = inject(Renderer2);

  private onScroll = () => this.update();
  private readonly observers: Array<ResizeObserver | MutationObserver> = [];
  private left = false;
  private right = false;

  constructor() {
    this.zone.runOutsideAngular(() => {
      this.host.addEventListener('scroll', this.onScroll, { passive: true });

      // The content is not its final width on first paint — card art and web fonts land
      // after — and a scroller only becomes scrollable once it is. Measuring once would
      // fade against a geometry that no longer exists a frame later.
      //
      // Every child is watched, not just the first, and the set is kept in step with the
      // host's children: a directive is created before Angular appends the host's content, so
      // at construction there is nothing to watch yet, and a later child can be the one that
      // gives the overflow. Watching only the host and the first child left `can-scroll-right`
      // on after the content shrank (MtgEngine#642).
      if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver((entries) => {
          // A child that has left reports its size of zero once, and that report is all it
          // is still needed for: an observer holds on to what it watches, so without this a
          // view switch would keep the whole replaced board alive until the page closes.
          for (const { target } of entries)
            if (target !== this.host && target.parentNode !== this.host) ro.unobserve(target);
          this.update();
        });
        // Observing an element twice is a no-op, so this can run over the whole child list.
        const watchChildren = () => {
          for (const child of Array.from(this.host.children)) ro.observe(child);
        };
        ro.observe(this.host);
        watchChildren();
        // No measure here: a child that joins reports its size when first observed, and one
        // that leaves reports a size of zero (and is let go), so the resize observer already
        // calls update().
        const mo = new MutationObserver(watchChildren);
        mo.observe(this.host, { childList: true });
        this.observers.push(ro, mo);
      }
      this.update();
    });
  }

  ngOnDestroy(): void {
    this.host.removeEventListener('scroll', this.onScroll);
    for (const observer of this.observers) observer.disconnect();
  }

  private update(): void {
    const el = this.host;
    // 2px: a fractional scrollLeft at either end must not leave a fade hanging over an
    // edge that has nothing past it.
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    if (left !== this.left) {
      this.left = left;
      this.toggle('can-scroll-left', left);
    }
    if (right !== this.right) {
      this.right = right;
      this.toggle('can-scroll-right', right);
    }
  }

  private toggle(cls: string, on: boolean): void {
    if (on) this.renderer.addClass(this.host, cls);
    else this.renderer.removeClass(this.host, cls);
  }
}
