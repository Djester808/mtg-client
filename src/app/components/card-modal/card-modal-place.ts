import { ElementRef, inject, NgZone } from '@angular/core';

/** A keeper watching the component being built. */
export function keepPlace(): PlaceKeeper {
  const keeper = new PlaceKeeper(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);
  // It only notes where the reader is, so a scroll need not check the app for changes.
  inject(NgZone).runOutsideAngular(() => keeper.watch());
  return keeper;
}

/** Milliseconds between two notes of the place while the reader scrolls. */
const NOTE_EVERY = 150;

/** Where the reader was, as last seen before a turn. */
interface Place {
  tabInView: boolean;
  /** What showed in the scroller, topmost first, and how far below its top. */
  rows: { el: HTMLElement; offset: number }[];
}

/**
 * Holds the reader's place across a rotation. By the window's resize the new styles already
 * apply, so the place is noted as the reader moves, not at the turn.
 */
export class PlaceKeeper {
  private place: Place = { tabInView: true, rows: [] };
  /** Where the last turn left a scroller. Until it moves from there the place stands. */
  private set: { box: HTMLElement; top: number } | null = null;
  private turning = false;

  constructor(private readonly host: HTMLElement) {}

  /** Notes the place as the reader scrolls, clicks and types. */
  watch(): void {
    // Looking on every scroll event would hold up the scroll of a long list. The first is noted
    // at once, then one every NOTE_EVERY while more come, the last after the scroll ended.
    let waiting = false;
    let missed = false;
    const note = () => {
      waiting = true;
      missed = false;
      this.scrolled();
      setTimeout(() => {
        waiting = false;
        if (missed) note();
      }, NOTE_EVERY);
    };
    this.host.addEventListener('scroll', () => (waiting ? (missed = true) : note()), true);
    // A click or a key can change what is shown, which is drawn by the next frame.
    const later = () => requestAnimationFrame(() => this.look());
    this.host.addEventListener('click', later, true);
    this.host.addEventListener('keyup', later, true);
  }

  scrolled(): void {
    if (this.set && this.set.box.scrollTop === this.set.top) return;
    this.look();
  }

  look(): void {
    const tab = this.tab();
    const box = tab && scrollerOf(this.host, tab);
    if (this.turning || !box) return;
    this.set = null;
    const { top, bottom } = viewOf(box);
    const at = tab.getBoundingClientRect();
    // Unscrolled, the reader is at the start, and stays there.
    const rows = box.scrollTop ? rowsIn(box, top, bottom) : [];
    this.place = { tabInView: at.top >= top - 1 && at.bottom <= bottom + 1, rows };
  }

  /**
   * Call on the window's resize, which precedes the media query change: it takes the focused
   * copy control before projection moves it. Call the result once the new layout is drawn,
   * with null when the layout did not turn. The control gets its focus back. Else the tab
   * being read (`reading`) comes into view if it was in view, and the first row if not.
   */
  turn(): (reading: boolean | null) => void {
    this.turning = true;
    const active = this.host.ownerDocument.activeElement as HTMLElement | null;
    const copy =
      active?.closest('[extra], [extra-top]') && this.host.contains(active) ? active : null;
    return (reading) => {
      this.turning = false;
      if (reading === null) return;
      if (copy?.isConnected) {
        copy.focus({ preventScroll: true });
        scrollWithin(this.host, copy, 'nearest');
      } else if (reading && this.place.tabInView) {
        const tab = this.tab();
        if (tab) this.keep(scrollWithin(this.host, tab, 'center'));
      } else {
        this.keep(this.showRow());
      }
    };
  }

  private tab(): HTMLElement | null {
    return this.host.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  }

  private keep(box: HTMLElement | null): void {
    if (box) this.set = { box, top: box.scrollTop };
  }

  /** Puts the first noted row that is still drawn in a scroller back where it was. */
  private showRow(): HTMLElement | null {
    for (const { el, offset } of this.place.rows) {
      const box = el.getClientRects().length ? scrollerOf(this.host, el) : null;
      if (!box) continue;
      const { top, bottom } = viewOf(box);
      const rect = el.getBoundingClientRect();
      // A shorter view still shows the whole row.
      const at = Math.min(offset, Math.max(0, bottom - top - rect.height));
      box.scrollTop += rect.top - top - at;
      return box;
    }
    return null;
  }
}

/** What starts in the view, in page order. Only looks inside what the view touches. */
function rowsIn(parent: HTMLElement, top: number, bottom: number): Place['rows'] {
  return (Array.from(parent.children) as HTMLElement[]).flatMap((el) => {
    const rect = el.getBoundingClientRect();
    // `display: contents` draws no box of its own, but its children do.
    if (!rect.height) return getComputedStyle(el).display === 'none' ? [] : rowsIn(el, top, bottom);
    if (rect.bottom < top - 1 || rect.top >= bottom) return [];
    const inside = rowsIn(el, top, bottom);
    return rect.top >= top - 1 ? [{ el, offset: rect.top - top }, ...inside] : inside;
  });
}

/** The part of a scroller that shows, below what it keeps clear at its top. */
function viewOf(box: HTMLElement): { top: number; bottom: number } {
  const view = box.getBoundingClientRect();
  const top = view.top + (parseFloat(getComputedStyle(box).scrollPaddingTop) || 0);
  return { top, bottom: view.bottom };
}

function scrollerOf(host: HTMLElement, el: HTMLElement): HTMLElement | null {
  let box = el.parentElement;
  while (box && box !== host && !isScroller(box)) box = box.parentElement;
  return box === host ? null : box;
}

/**
 * Brings `el` into view in its own scroller only, and answers it. `scrollIntoView` scrolls
 * every ancestor, the clipped window included, which a finger cannot scroll back.
 */
function scrollWithin(
  host: HTMLElement,
  el: HTMLElement,
  block: 'center' | 'nearest',
): HTMLElement | null {
  const box = scrollerOf(host, el);
  if (!box) return null;
  const { top, bottom } = viewOf(box);
  const item = el.getBoundingClientRect();
  if (block === 'center') box.scrollTop += (item.top + item.bottom - top - bottom) / 2;
  // mutation-gate equivalent `item.top <= top`: at the edge it scrolls by zero.
  else if (item.top < top) box.scrollTop += item.top - top;
  // mutation-gate equivalent `item.bottom >= bottom`: at the edge it scrolls by zero.
  else if (item.bottom > bottom) box.scrollTop += item.bottom - bottom;
  return box;
}

/** The columns and the window scroll; the tab strip pans sideways and is not one of them. */
function isScroller(el: HTMLElement): boolean {
  if (!el.matches('.modal-info-col, .modal-body, .card-modal')) return false;
  return ['auto', 'scroll'].includes(getComputedStyle(el).overflowY);
}
