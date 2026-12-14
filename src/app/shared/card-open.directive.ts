import { Directive, EventEmitter, HostBinding, HostListener, Input, Output } from '@angular/core';

/**
 * A card tile's or a deck row's one keyboard stop (MtgEngine#258):
 * `<button [appCardOpen]="name" (keyOpen)="open(card)">`.
 *
 * The button is empty and stretched over the art or the row by the global `.card-open`
 * rule, so Tab reaches the card itself, a screen reader hears its name, and nothing is
 * nested inside it.
 *
 * It is a keyboard surface only. The `.card-open` rule gives it `pointer-events: none`, so a
 * press, a click or a drag goes to the art or the row under it exactly as before it existed:
 * the deck's reorder drags, the search tile's native drag, the single-click description, the
 * double-click modal and the touch sheet. A pointer never focuses it either.
 *
 * Enter or Space on a button fires a click with no click count (`detail === 0`), which is
 * also what a screen reader sends: that click becomes `keyOpen` and goes no further. A click
 * that counts (a script's synthetic pointer click) passes on to the page untouched.
 */
@Directive({ selector: 'button[appCardOpen]', standalone: true })
export class CardOpenDirective {
  /** The card's name: what the button is called. */
  @HostBinding('attr.aria-label') @Input({ required: true }) appCardOpen!: string;
  /** Enter or Space on the button: the page opens the card's details. */
  @Output() keyOpen = new EventEmitter<void>();

  @HostBinding('attr.type') readonly type = 'button';
  @HostBinding('class.card-open') readonly cardOpen = true;
  @HostBinding('attr.aria-haspopup') readonly hasPopup = 'dialog';

  @HostListener('click', ['$event']) onClick(e: MouseEvent): void {
    if (e.detail !== 0) return;
    e.stopPropagation();
    this.keyOpen.emit();
  }
}
