import {
  Directive,
  ElementRef,
  Input,
  NgZone,
  OnDestroy,
  Renderer2,
  booleanAttribute,
  inject,
} from '@angular/core';

/** A touch, wheel or press gives the reader control of the strip (MtgEngine#670). */
const READER_EVENTS = ['touchstart', 'wheel', 'pointerdown', 'mousedown'] as const;

/**
 * Marks a scroller with `can-scroll-left` / `-right` / `-up` / `-down` while there is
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
 *
 * A strip of controls (the suggestions pool's filter chips) also asks for the two things the
 * fade alone cannot give: its chosen item in view when it opens, and the item focus lands on
 * clear of the fade. Both centre the item, as the community tabs do on their own (MtgEngine#654,
 * #680); that strip can move onto these inputs once MtgEngine#670 has landed.
 */
@Directive({
  selector: '[appScrollEdges]',
  exportAs: 'appScrollEdges',
  standalone: true,
})
export class ScrollEdgesDirective implements OnDestroy {
  /**
   * The item the strip opens on (the active tab, a chosen chip), as a selector inside it. It is
   * kept centred while the strip pans and its size changes (fonts landing, the reader's text
   * size), until the reader moves the strip or focuses into it; after that the scroll position
   * is theirs.
   */
  @Input() scrollEdgesChosen: string | null = null;

  /**
   * Centre an item on keyboard or programmatic focus. Chrome scrolls a focused element into
   * view only when none of it shows, so Tab and the arrow keys could stop on a chip half
   * under the fade or half off the strip (MtgEngine#654, #680).
   */
  @Input({ transform: booleanAttribute }) scrollEdgesFollowFocus = false;

  /** Reveal newly added controls without moving focus away from the filter being edited. */
  @Input({ transform: booleanAttribute }) scrollEdgesFollowAdd = false;

  private readonly host = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
  private readonly zone = inject(NgZone);
  private readonly renderer = inject(Renderer2);

  private onScroll = () => this.update();
  /** A swipe, a wheel turn, a press or focus on the strip: its position is the reader's now. */
  private onReader = (event: Event) => {
    this.moved = true;
    // Focus is a default action of the press. A tap can also send a compatibility
    // mousedown after pointerup. Forget even a press that never takes focus.
    if (event.type === 'pointerdown' || event.type === 'mousedown') {
      this.pressed = event.target as Node;
      setTimeout(() => (this.pressed = null));
    }
  };
  private pressed: Node | null = null;
  private onFocusIn = (event: FocusEvent) => {
    this.moved = true;
    // Moving a button between down and up loses its click. The press may
    // have landed on an icon or label inside the focused button.
    const item = event.target as HTMLElement;
    // The strip itself taking focus centres it on itself, which moves nothing.
    if (this.scrollEdgesFollowFocus && !item.contains(this.pressed)) this.centre(item);
  };
  private moved = false;
  private readonly observers: Array<ResizeObserver | MutationObserver> = [];
  private readonly marked = new Set<string>();

  constructor() {
    this.zone.runOutsideAngular(() => {
      this.host.addEventListener('scroll', this.onScroll, { passive: true });
      this.host.addEventListener('focusin', this.onFocusIn);
      // Passive, so these never hold the browser's scroll back while they run.
      for (const type of READER_EVENTS)
        // mutation-gate equivalent `{}`: passive only stops a listener cancelling the scroll, and this one never calls preventDefault
        // mutation-gate equivalent `false`: passive only stops a listener cancelling the scroll, and this one never calls preventDefault
        this.host.addEventListener(type, this.onReader, { passive: true });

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
          this.keepChosen();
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
        // A strip that held no controls is being drawn, with its filters already set: it opens at
        // the start, and only a control that joins others counts as added.
        let held = this.host.childElementCount > 0;
        const mo = new MutationObserver((changes) => {
          watchChildren();
          const joined = held;
          held = this.host.childElementCount > 0;
          if (!this.scrollEdgesFollowAdd || !joined) return;
          // Angular inserts comment anchors too. Centre only the last control added this turn.
          let added: HTMLElement | undefined;
          for (const change of changes)
            for (const node of Array.from(change.addedNodes))
              if (node instanceof HTMLElement && node.parentElement === this.host) added = node;
          if (added) this.centre(added);
        });
        mo.observe(this.host, { childList: true });
        this.observers.push(ro, mo);
      }
      this.update();
    });
  }

  ngOnDestroy(): void {
    this.host.removeEventListener('scroll', this.onScroll);
    this.host.removeEventListener('focusin', this.onFocusIn);
    // mutation-gate equivalent `;`: once destroyed nothing measures, so a press can no longer change where the strip sits; this only lets the listeners go
    for (const type of READER_EVENTS) this.host.removeEventListener(type, this.onReader);
    for (const observer of this.observers) observer.disconnect();
  }

  /**
   * On every resize, not once: the strip only pans once its content has its final width, and
   * the chosen item may be marked a render later. Never on a scroll: a scroll the reader did
   * not start with a touch, wheel or press (a screen reader moving through the tabs,
   * find-in-page, scrollIntoView) would be pulled straight back (MtgEngine#670 review). A strip
   * that does not pan clamps the centring to where it is.
   */
  private keepChosen(): void {
    if (this.moved || !this.scrollEdgesChosen) return;
    const chosen = this.host.querySelector<HTMLElement>(this.scrollEdgesChosen);
    if (chosen) this.centre(chosen);
  }

  private update(): void {
    const el = this.host;
    // 2px: a fractional scrollLeft at either end must not leave a fade hanging over an
    // edge that has nothing past it.
    this.mark('can-scroll-left', el.scrollLeft > 2);
    this.mark('can-scroll-right', el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
    this.mark('can-scroll-up', el.scrollTop > 2);
    this.mark('can-scroll-down', el.scrollTop + el.clientHeight < el.scrollHeight - 2);
  }

  /** Writes a class only when its edge flips. */
  private mark(cls: string, on: boolean): void {
    if (on === this.marked.has(cls)) return;
    if (on) this.marked.add(cls);
    else this.marked.delete(cls);
    this.toggle(cls, on);
  }

  /**
   * Centre an item in the strip; the browser clamps scrollLeft to the strip's ends, so a
   * first or last item stops there. scrollLeft is set directly rather than through
   * scrollIntoView, which also scrolls every scrollable ancestor and would jump the page or
   * the dialog. Measured from the drawn boxes, since the item's offset parent need not be the
   * strip; divided by the drawn scale, since a dialog may still be zooming in.
   */
  centre(item: HTMLElement): void {
    const strip = this.host;
    const box = strip.getBoundingClientRect();
    const scale = box.width / strip.offsetWidth || 1;
    const at = item.getBoundingClientRect();
    const middle = box.left + (strip.clientLeft + strip.clientWidth / 2) * scale;
    strip.scrollLeft += (at.left + at.width / 2 - middle) / scale;
  }

  private toggle(cls: string, on: boolean): void {
    if (on) this.renderer.addClass(this.host, cls);
    else this.renderer.removeClass(this.host, cls);
  }
}
