import { Directive, ElementRef, NgZone, OnDestroy, OnInit, inject } from '@angular/core';

/**
 * Lets a board pin its head (the deck's board row and filter bar) only while that leaves at
 * least half of the scrolling area for the cards. Otherwise the board gets `is-unpinned` and
 * the head scrolls away with them.
 *
 * No screen size can say this: the rows' height follows the text size and the font, and the
 * area under the page header follows how that header wraps. At 1024 x 550 and 200% text the
 * pinned rows covered every card, and Filters and View could not be reached (MtgEngine#846).
 *
 * It decides only while the board is at the top with no panel of the bar open. At the top a
 * pinned head and a scrolling one sit in the same place, so nothing moves under the reader.
 */
@Directive({
  selector: '[appPinRoom]',
  standalone: true,
})
export class PinRoomDirective implements OnInit, OnDestroy {
  private readonly board = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
  private readonly zone = inject(NgZone);
  private readonly sizes = new ResizeObserver(() => this.measure());
  private readonly children = new MutationObserver(() => this.watch());
  private readonly panels = new MutationObserver(() => this.measure());
  private scroller?: HTMLElement;
  private readonly onScroll = () => {
    if (this.scroller?.scrollTop === 0) this.measure();
  };

  ngOnInit(): void {
    this.zone.runOutsideAngular(() => {
      this.children.observe(this.board, { childList: true });
      this.panels.observe(this.board, { subtree: true, attributeFilter: ['aria-expanded'] });
      this.watch();
    });
  }

  ngOnDestroy(): void {
    this.sizes.disconnect();
    this.children.disconnect();
    this.panels.disconnect();
    this.scroller?.removeEventListener('scroll', this.onScroll);
  }

  private parts(): HTMLElement[] {
    return Array.from(
      this.board.querySelectorAll<HTMLElement>(':scope > .board-row, :scope > .filter-bar'),
    );
  }

  /** The area the head is pinned in: the board itself, or the page where the board grows. */
  private port(): HTMLElement {
    for (let el: HTMLElement | null = this.board; el; el = el.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
    }
    return this.board.ownerDocument.documentElement;
  }

  /** Rows come and go (a turned screen moves the board row into the header). */
  private watch(): void {
    this.sizes.disconnect();
    const root = this.board.ownerDocument.documentElement;
    const port = this.port();
    this.scroller?.removeEventListener('scroll', this.onScroll);
    this.scroller = port;
    port.addEventListener('scroll', this.onScroll, { passive: true });
    for (const el of [root, port, this.board, ...this.parts()]) {
      this.sizes.observe(el, { box: 'border-box' });
    }
  }

  private measure(): void {
    // The token row's first filter once unpinned the bar under the reader, and Done put the
    // focus above the window.
    if (this.scroller!.scrollTop > 0) return;
    if (this.board.querySelector(':scope > .filter-bar [aria-expanded="true"]')) return;
    // Read what the stylesheet would pin, without this class in the way. Both changes are
    // made before the browser paints.
    this.board.classList.remove('is-unpinned');
    const pinned = this.parts()
      .filter((el) => getComputedStyle(el).position === 'sticky')
      .reduce((sum, el) => sum + el.offsetHeight, 0);
    this.board.classList.toggle('is-unpinned', pinned * 2 > this.scroller!.clientHeight);
  }
}
