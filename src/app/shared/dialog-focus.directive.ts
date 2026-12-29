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

/** The windows that are open, the newest last. */
const open: DialogFocusDirective[] = [];

/** Where a window was last pressed: on what, and how far down it. */
interface Press {
  on: Element;
  down: number;
}

/** Whether `control` comes after the press in document order (before it, going back). */
function isPast(control: Element, { on, down }: Press, back: boolean): boolean {
  const where = on.compareDocumentPosition(control);
  if (where & Node.DOCUMENT_POSITION_CONTAINS) return false;
  // A press on the space between a box's controls: they are told apart by where they are.
  if (where & Node.DOCUMENT_POSITION_CONTAINED_BY) {
    const y = on.getBoundingClientRect().top + down;
    const box = control.getBoundingClientRect();
    return back ? box.bottom <= y : box.top >= y;
  }
  const side = back ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  return !!(where & side);
}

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
  private press: Press | null = null;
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
    open.push(this);
    this.press = null;
    host.addEventListener('pointerdown', this.remember, true);
    this.document.addEventListener('keydown', this.fromOutside, true);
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
    // A window that focuses itself (the scanner, after a step goes) is outside its own loop.
    if (active === this.host.nativeElement) {
      event.preventDefault();
      this.goOn(event.shiftKey);
    } else if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }
  private readonly remember = (event: PointerEvent) => {
    const on = event.target as Element;
    this.press = { on, down: event.clientY - on.getBoundingClientRect().top };
  };
  /**
   * A click on a window's words leaves focus on the page, so that PageDown and the arrows
   * still scroll what was clicked (MtgEngine#1084). The window hears no key from there: the
   * top one takes Tab and Escape from the document.
   */
  private readonly fromOutside = (event: KeyboardEvent) => {
    if ((event.key !== 'Tab' && event.key !== 'Escape') || event.defaultPrevented) return;
    if (open.filter((w) => w.trapFocus).pop() !== this) return;
    const host = this.host.nativeElement;
    const active = this.document.activeElement!;
    // Focus in a window, or in a menu lifted out of one, has its own keys. A window or a popover
    // around this one does not count where focus is on what holds this one: a click on the
    // words of Build's filters sheet focuses its `<dialog>`, which lies inside Build
    // (MtgEngine#1094), and one on the title of a list in Filters focuses the Filters popover.
    // The toast layer is a popover but no menu: its keys are the window's to take.
    const menu = active.closest('[popover]:not(.toast-layer), [role="menu"]');
    if (
      host.contains(event.target as Node) ||
      (!active.contains(host) && open.some((w) => w.host.nativeElement.contains(active))) ||
      (menu && !menu.contains(host))
    )
      return;
    if (event.key === 'Tab') {
      event.preventDefault();
      // What holds this window must not move the focus again.
      if (active.contains(host)) event.stopPropagation();
      this.goOn(event.shiftKey);
      return;
    }
    // Escape from nowhere (the page, or what holds the window), and from a toast, which leaves
    // an open window to close first (MtgEngine#1078).
    if (!active.contains(host) && !active.closest('.toast-layer')) return;
    // Sent again from the window, so whatever closes it hears it, and hears it once.
    event.stopPropagation();
    const again = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    if (!host.dispatchEvent(again)) event.preventDefault();
  };
  /** The next control after the last click in the window (before it, going back), else an end. */
  private goOn(back: boolean) {
    const controls = this.controls();
    if (back) controls.reverse();
    const press = this.press?.on.isConnected ? this.press : null;
    const next = press && controls.find((control) => isPast(control, press, back));
    (next ?? controls[0])?.focus();
  }
  ngOnDestroy() {
    if (this.active) this.restoreFocus();
  }
  private restoreFocus() {
    this.active = false;
    open.splice(open.indexOf(this), 1);
    this.host.nativeElement.removeEventListener('pointerdown', this.remember, true);
    this.document.removeEventListener('keydown', this.fromOutside, true);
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
        // An unchecked radio and the like: Tab does not stop on it.
        element.getAttribute('tabindex') !== '-1' &&
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility === 'visible' &&
        !element.closest('[inert]'),
    );
  }
}
