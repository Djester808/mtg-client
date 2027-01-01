import { motionReduced } from '../shared/reorder-motion.directive';
import {
  Directive,
  EventEmitter,
  ElementRef,
  HostBinding,
  HostListener,
  Input,
  NgZone,
  OnDestroy,
  Output,
  afterRender,
  inject,
} from '@angular/core';
import { BreakpointsService } from '../shared/breakpoints.service';

/** A panel over rows that scroll away starts over them rather than have less than this. */
const MIN_PANEL_HEIGHT = 320;

/** Reserve scroll distance, never a column, for the drawer over either workspace. */
@Directive({ selector: '[appBoardOverlay]', standalone: true })
export class BoardOverlayDirective implements OnDestroy {
  @HostBinding('class.has-overlay') @Input() appBoardOverlay = false;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly breakpoints = inject(BreakpointsService);
  private readonly zone = inject(NgZone);
  private readonly resize = new ResizeObserver(() => this.measure());
  private watched: HTMLElement[] = [];
  private returning?: AbortController;
  private scroller?: HTMLElement;
  /** The widest panel since the board was covered: less room would move a board scrolled to it. */
  private reserved = 0;
  /** The drawer's width before Wide (MtgEngine#1159): a wide drawer reserves no more than that. */
  private rest = 0;
  private named = false;
  /** The keyboard reached a card the wide drawer hides, where scrolling cannot show it. */
  @Output() readonly obscured = new EventEmitter<void>();

  constructor() {
    afterRender(() => {
      if (!this.appBoardOverlay || this.breakpoints.isNavCollapsed()) {
        if (this.watched.length) this.stop();
        return;
      }
      const next = Array.from(
        this.host.querySelectorAll<HTMLElement>(
          ':scope > .is-open:not(.is-board), :scope > :is(.groups-area,.grid-area) > :is(.board-row,.free-bar,app-card-grid-filters), .groups-list.is-free > .free-col',
        ),
      );
      if (next.length === this.watched.length && next.every((el, i) => this.watched[i] === el))
        return;
      this.returning?.abort();
      this.resize.disconnect();
      this.watched = next;
      // The host too: the panel's top depends on the height left under the rows.
      this.zone.runOutsideAngular(() =>
        [this.host, ...next].forEach((el) => this.resize.observe(el)),
      );
      this.measure();
    });
  }

  private measure() {
    const panel = this.watched.find((el) => el.parentElement === this.host);
    const area = this.host.querySelector<HTMLElement>('.groups-area,.grid-area');
    if (!panel || !area || area.inert) {
      this.host.style.removeProperty('--overlay-top');
      return this.clear();
    }
    const scroller = area.querySelector<HTMLElement>('.groups-list.is-free') ?? area;
    if (scroller !== this.scroller) {
      this.clear();
      this.scroller = scroller;
      scroller.tabIndex = 0;
      this.named = !scroller.hasAttribute('role');
      if (this.named) {
        scroller.setAttribute('role', 'region');
        scroller.setAttribute('aria-label', 'Cards');
      }
    }
    const origin = this.host.getBoundingClientRect();
    const edge = area.getBoundingClientRect().top;
    const tools = this.watched.filter((el) => el !== panel && !el.matches('.free-col'));
    // A pinned row is measured where it stays. A row that has scrolled away, a sticky one the
    // board has pushed out included, is measured where it stands with the board at the top,
    // or the panel would cover it once the reader scrolls back up.
    const bottom = Math.max(
      0,
      ...tools.map((el) => {
        const rect = el.getBoundingClientRect();
        const moves = rect.top < edge - 1 || getComputedStyle(el).position !== 'sticky';
        return rect.bottom - origin.top + (moves ? area.scrollTop : 0);
      }),
    );
    const row = tools.find((el) => el.classList.contains('board-row'));
    const filter = tools.find((el) => el.matches('app-card-grid-filters'));
    const left =
      row && filter && row.getBoundingClientRect().bottom > filter.getBoundingClientRect().top
        ? row.getBoundingClientRect().width
        : 0;
    this.markFit(scroller);
    const width = panel.offsetWidth;
    if (!panel.classList.contains('is-wide')) this.rest = width;
    this.reserved = Math.max(this.reserved, this.rest);
    const top = Math.min(bottom, Math.max(0, origin.height - MIN_PANEL_HEIGHT));
    this.host.style.setProperty('--overlay-top', top + 'px');
    this.host.style.setProperty('--filter-left', left + 'px');
    this.host.classList.add('board-covered');
    this.host.style.setProperty('--board-cover', width + 'px');
    this.host.style.setProperty('--board-reserve', this.reserved + 'px');
  }

  /**
   * A free list whose columns fit must not gain a scrollbar for the drawer's room; a wider one
   * keeps its own. Read from where the columns end, which that room does not move.
   */
  private markFit(list: HTMLElement) {
    const end = list.querySelector(':scope > .col-insert-line:last-child');
    if (!end) return;
    const width =
      end.getBoundingClientRect().right -
      list.getBoundingClientRect().left +
      list.scrollLeft +
      parseFloat(getComputedStyle(list).paddingRight);
    list.classList.toggle('fits-width', width <= list.clientWidth + 0.5);
  }

  @HostListener('focusin', ['$event.target'])
  reveal(target: HTMLElement) {
    const board = this.scroller;
    if (!board || !this.appBoardOverlay || !board.contains(target) || target === board) return;
    const card = target.closest('app-card-tile,.free-card,.card-tile') ?? target;
    const rect = card.getBoundingClientRect();
    const start = board.getBoundingClientRect().left;
    const end =
      this.host.getBoundingClientRect().right -
      parseFloat(this.host.style.getPropertyValue('--board-cover'));
    if (target.closest('app-card-grid-filters,.board-row,.free-bar')) return;
    const wide = this.host.querySelector(':scope > .is-wide.is-open');
    // A pointer press beside the wide drawer focuses a tile's button. Panning then would move it
    // from under the pointer and lose the press; only the keyboard needs the card brought out.
    if (wide && !target.matches(':focus-visible')) return;
    if (rect.left < start + 4) board.scrollLeft += rect.left - start - 4;
    else if (rect.right > end - 4) board.scrollLeft += rect.right - end + 4;
    if (wide && card.getBoundingClientRect().left >= wide.getBoundingClientRect().left)
      this.obscured.emit();
  }

  private stop() {
    this.resize.disconnect();
    this.watched = [];
    const board = this.scroller;
    if (!board) return this.clear();
    const end = board.classList.contains('is-free')
      ? Math.max(0, board.scrollWidth - board.clientWidth - this.reserved)
      : 0;
    if (board.scrollLeft <= end || motionReduced(document)) return this.clear();
    this.returning = new AbortController();
    const signal = this.returning.signal;
    this.zone.runOutsideAngular(() => {
      board.addEventListener('scrollend', () => this.clear(), { signal });
      // Older WebKit has no scrollend event. Also clear if the scroll is interrupted.
      const fallback = setTimeout(() => this.clear(), 700);
      signal.addEventListener('abort', () => clearTimeout(fallback));
      board.scrollTo({ left: end, behavior: 'smooth' });
    });
  }

  private clear() {
    this.returning?.abort();
    const board = this.scroller;
    if (board?.matches('.grid-area')) board.tabIndex = -1;
    else board?.removeAttribute('tabindex');
    if (this.named) {
      board?.removeAttribute('role');
      board?.removeAttribute('aria-label');
      this.named = false;
    }
    board?.classList.remove('fits-width');
    this.scroller = undefined;
    this.reserved = 0;
    this.host.classList.remove('board-covered');
    this.host.style.removeProperty('--board-cover');
    this.host.style.removeProperty('--board-reserve');
  }

  ngOnDestroy() {
    this.resize.disconnect();
    this.clear();
  }
}
