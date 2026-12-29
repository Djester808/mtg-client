import {
  Directive,
  ElementRef,
  HostBinding,
  HostListener,
  inject,
  Input,
  OnDestroy,
} from '@angular/core';
import { focusHeading } from '../../shared/route-focus.service';

/** A press of "Load more" that the reader is still waiting on. */
interface Press {
  button: HTMLElement;
  /** The boxes the button was drawn in. */
  boxes: Node[];
  height: number;
  keyboard: boolean;
  /** The entries that were there. */
  before: Set<Element>;
  forget(): void;
}

let waiting: Press | null = null;

/**
 * A "Load more" button. While its page is on the way it is off but keeps the focus
 * (`aria-disabled`, not `disabled`) and ignores presses. When the last page takes it away the
 * focus goes to the first new entry, without scrolling. When a failure takes its place,
 * `app-load-error` asks `takeLoadMoreFocus` what to do with the focus.
 */
@Directive({
  selector: 'button[appLoadMore]',
  standalone: true,
})
export class LoadMoreDirective implements OnDestroy {
  /** The next page is on the way. */
  @Input('appLoadMore') loading: boolean | '' | null = false;
  /** Selects one entry of the list the button adds to. */
  @Input() entries = '';

  @HostBinding('attr.aria-disabled') get off(): 'true' | null {
    return this.loading ? 'true' : null;
  }

  private readonly button = inject<ElementRef<HTMLButtonElement>>(ElementRef).nativeElement;

  constructor() {
    // Capture runs before the screen's own (click).
    this.button.addEventListener(
      'click',
      (event) => {
        if (this.loading) event.stopImmediatePropagation();
      },
      true,
    );
  }

  @HostListener('click', ['$event']) press(event: MouseEvent): void {
    waiting?.forget();
    const doc = this.button.ownerDocument;
    if (doc.activeElement !== this.button) return;
    const boxes: Node[] = [];
    for (let box = this.button.parentNode; box; box = box.parentNode) boxes.push(box);
    // A reader who goes elsewhere meanwhile is not brought back.
    const moved = (next: Event) => {
      if (next.type === 'keydown' && (next as KeyboardEvent).key !== 'Tab') return;
      if (next.type === 'focusin' && next.target === this.button) return;
      forget();
    };
    const events = ['focusin', 'pointerdown', 'keydown'];
    const forget = () => {
      for (const name of events) doc.removeEventListener(name, moved, true);
      waiting = null;
    };
    for (const name of events) doc.addEventListener(name, moved, true);
    waiting = {
      button: this.button,
      boxes,
      height: this.button.offsetHeight,
      // A click made by a key has no click count.
      keyboard: event.detail === 0,
      before: new Set(this.list()),
      forget,
    };
  }

  ngOnDestroy(): void {
    // A failure has taken the press by then: its view is made in the same pass.
    if (waiting?.button === this.button) setTimeout(() => this.goToNew());
  }

  private list(): HTMLElement[] {
    if (!this.entries) return [];
    return Array.from(this.button.ownerDocument.querySelectorAll<HTMLElement>(this.entries));
  }

  /** The last page: on from where the reader was, to what it brought. */
  private goToNew(): void {
    if (waiting?.button !== this.button) return;
    const { before, forget } = waiting;
    forget();
    const active = this.button.ownerDocument.activeElement;
    if (active !== this.button.ownerDocument.body && active !== this.button) return;
    // Another screen has none of the entries that were there.
    if (!Array.from(before).some((entry) => entry.isConnected)) return;
    const next = this.list().find((entry) => !before.has(entry));
    if (next) focusHeading(next, { preventScroll: true });
  }
}

/** Whether any of `height` pixels from the top of `element` can be seen. */
function onScreen(element: HTMLElement, height: number): boolean {
  let top = 0;
  const page = element.ownerDocument.documentElement;
  let bottom = page.clientHeight;
  // The viewport stands for the page and its body; a box that is not drawn cuts nothing off.
  for (let box = element.parentElement; box; box = box.parentElement) {
    if (box === page || box === element.ownerDocument.body || !box.getClientRects().length)
      continue;
    if (getComputedStyle(box).overflowY === 'visible') continue;
    const edges = box.getBoundingClientRect();
    top = Math.max(top, edges.top);
    bottom = Math.min(bottom, edges.bottom);
  }
  const place = element.getBoundingClientRect().top;
  return place < bottom && place + height > top;
}

/**
 * What a failure drawn where a "Load more" was does with the focus the reader had on it:
 * `show` takes it and brings the failure into view; `keep` takes it for a keyboard reader who
 * has scrolled away, without moving the page; null leaves focus and page alone. Asked once.
 */
export function takeLoadMoreFocus(beside: HTMLElement): 'show' | 'keep' | null {
  if (!waiting || !waiting.boxes.includes(beside.parentNode!)) return null;
  const { button, height, keyboard, forget } = waiting;
  forget();
  const active = beside.ownerDocument.activeElement;
  if (active !== beside.ownerDocument.body && active !== button) return null;
  if (onScreen(beside, height)) return 'show';
  return keyboard ? 'keep' : null;
}
