import { Directive, ElementRef, HostListener, inject } from '@angular/core';

/** The "Load more" the reader is still waiting on, and the boxes it was drawn in. */
let waiting: { button: HTMLElement; boxes: Node[]; forget(): void } | null = null;

/**
 * A "Load more" button. A failure takes its place, and a button that is off or gone drops the
 * focus it held to the page: `app-load-error` asks `takeLoadMoreFocus` whether it was there.
 */
@Directive({ selector: 'button[appLoadMore]', standalone: true })
export class LoadMoreDirective {
  private readonly button = inject<ElementRef<HTMLButtonElement>>(ElementRef).nativeElement;

  @HostListener('click') press(): void {
    waiting?.forget();
    const doc = this.button.ownerDocument;
    if (doc.activeElement !== this.button) return;
    const boxes: Node[] = [];
    for (let box = this.button.parentNode; box; box = box.parentNode) boxes.push(box);
    // A reader who goes elsewhere meanwhile is not brought back.
    const moved = (event: Event) => {
      if (event.type === 'keydown' && (event as KeyboardEvent).key !== 'Tab') return;
      if (event.type === 'focusin' && event.target === this.button) return;
      forget();
    };
    const events = ['focusin', 'pointerdown', 'keydown'];
    const forget = () => {
      for (const name of events) doc.removeEventListener(name, moved, true);
      waiting = null;
    };
    for (const name of events) doc.addEventListener(name, moved, true);
    waiting = { button: this.button, boxes, forget };
  }
}

/**
 * Whether the reader was on a "Load more" drawn in the same box as `beside`, and the page or
 * that button still has the focus. Asked once: the answer forgets the press.
 */
export function takeLoadMoreFocus(beside: HTMLElement): boolean {
  if (!waiting || !waiting.boxes.includes(beside.parentNode!)) return false;
  const { button, forget } = waiting;
  forget();
  const active = beside.ownerDocument.activeElement;
  return active === beside.ownerDocument.body || active === button;
}
