import { DOCUMENT } from '@angular/common';
import {
  AfterViewChecked,
  Attribute,
  Directive,
  ElementRef,
  HostListener,
  Input,
  OnDestroy,
  inject,
} from '@angular/core';
import { enterLayer, Layer } from './layer-motion';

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
  private ancestor: HTMLElement | null = null;
  private previous: HTMLElement | null = null;
  private leave?: () => void;
  // Only static modal panels opt in by default. The floating card has its own
  // lifecycle and binds aria-modal dynamically. Inline panels can opt out.
  constructor(
    @Attribute('aria-modal') private modal: string | null,
    @Attribute('appDialogFocus') private motion: Layer | 'inline' | null,
  ) {}
  ngAfterViewChecked() {
    if (this.active === this.dialogActive) return;
    if (!this.dialogActive) return this.restoreFocus();
    this.active = true;
    if (this.modal === 'true' && this.motion !== 'inline')
      this.leave = enterLayer(this.host.nativeElement, this.motion || 'dialog');
    this.previous = this.document.activeElement as HTMLElement | null;
    // A control marked [autofocus] is where the dialog's task starts (the Name field of a
    // create form); otherwise the first control.
    const host = this.host.nativeElement;
    // A click on the words lands on the window itself. Left to the page it went to the body,
    // where the window hears no key and Shift+Tab walks out behind it (MtgEngine#1084).
    if (!host.hasAttribute('tabindex')) host.tabIndex = -1;
    // A backdrop press can focus the page. Angular detaches the dialog before destroy.
    this.ancestor = host.parentElement?.closest<HTMLElement>('[tabindex]') ?? null;
    const preferred = host.hasAttribute('autofocus')
      ? host
      : host.querySelector<HTMLElement>('[autofocus]');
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
    // Focus on the dialog itself (a click on its words, or a step that went) is outside the
    // loop: left to the browser, Tab stops on a scrolling body, and Shift+Tab leaves from there.
    const self = active === this.host.nativeElement;
    if (event.shiftKey && (active === first || self)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || self)) {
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
    const active = this.document.activeElement;
    if (
      target?.isConnected &&
      target !== active &&
      (active === this.document.body ||
        active === this.ancestor ||
        this.host.nativeElement.contains(active))
    )
      target.focus({ preventScroll: true });
    this.leave?.();
  }
  private controls() {
    // A reserved control (such as Clear before the first filter) has a box
    // but cannot receive focus, so it cannot be either end of the Tab loop. Nor can
    // one inside an inert part of the dialog (rows off while they are sent).
    return Array.from(
      this.host.nativeElement.querySelectorAll<HTMLElement>(
        'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex="0"]',
      ),
    ).filter(
      (element) =>
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility === 'visible' &&
        !element.closest('[inert]'),
    );
  }
}
