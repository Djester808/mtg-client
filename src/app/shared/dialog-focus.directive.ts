import { DOCUMENT } from '@angular/common';
import {
  AfterViewChecked,
  Directive,
  ElementRef,
  HostListener,
  Input,
  OnDestroy,
  inject,
} from '@angular/core';

/** Keeps keyboard focus in a modal and returns it to the control that opened it. */
@Directive({ selector: '[appDialogFocus]', standalone: true })
export class DialogFocusDirective implements AfterViewChecked, OnDestroy {
  /** A responsive panel can enter and leave dialog mode without being destroyed. */
  @Input() dialogActive = true;
  private active = false;
  /**
   * Whether Tab stays inside. A dialog shown without its backdrop (the search panel's
   * floating preview) is not modal: focus goes in and comes back, but Tab may leave it.
   */
  @Input() trapFocus = true;
  /**
   * Where focus goes back to, as a selector looked up when the dialog closes. For an opener
   * that can be re-rendered while the dialog is open (an edit in a tile's touch sheet
   * rebuilds the tile), so the element focused at open may be gone by then. Falls back to
   * that element when nothing matches.
   */
  @Input() returnFocusTo: string | null = null;

  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private previous: HTMLElement | null = null;
  ngAfterViewChecked() {
    if (this.active === this.dialogActive) return;
    if (!this.dialogActive) return this.restoreFocus();
    this.active = true;
    this.previous = this.document.activeElement as HTMLElement | null;
    // A control marked [autofocus] is where the dialog's task starts (the Name field of a
    // create form); otherwise the first control.
    const preferred = this.host.nativeElement.querySelector<HTMLElement>('[autofocus]');
    (preferred ?? this.controls()[0])?.focus({ preventScroll: true });
  }
  @HostListener('keydown', ['$event']) keydown(event: KeyboardEvent) {
    if (event.key !== 'Tab' || !this.active || !this.trapFocus) return;
    const controls = this.controls();
    if (!controls.length) {
      event.preventDefault();
      return;
    }
    const first = controls[0],
      last = controls[controls.length - 1];
    const active = this.document.activeElement;
    // Focus on the dialog itself (tabindex -1, after the step it was on went) is before first.
    if (event.shiftKey && (active === first || active === this.host.nativeElement)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }
  ngOnDestroy() {
    if (this.active) this.restoreFocus();
  }
  private restoreFocus() {
    this.active = false;
    const named = this.returnFocusTo
      ? this.document.querySelector<HTMLElement>(this.returnFocusTo)
      : null;
    const target = named ?? this.previous;
    if (target?.isConnected && target !== this.document.activeElement)
      target.focus({ preventScroll: true });
  }
  private controls() {
    // A reserved control (such as Clear before the first filter) has a box
    // but cannot receive focus, so it cannot be either end of the Tab loop.
    return Array.from(
      this.host.nativeElement.querySelectorAll<HTMLElement>(
        'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex="0"]',
      ),
    ).filter(
      (element) =>
        element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible',
    );
  }
}
