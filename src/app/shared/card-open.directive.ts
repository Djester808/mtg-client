import { Directive, EventEmitter, HostBinding, HostListener, Input, Output } from '@angular/core';

/**
 * A card tile's or a deck row's one keyboard stop (MtgEngine#258):
 * `<button [appCardOpen]="name" (keyOpen)="open(card)">`.
 *
 * The button is empty and stretched over the art or the row by the global `.card-open`
 * rule, so Tab reaches the card itself, a screen reader hears its name, and nothing is
 * nested inside it.
 *
 * Only a key opens through it. Enter or Space on a button fires a click with no click count
 * (`detail === 0`), which is also what a screen reader sends: that click becomes `keyOpen`
 * and goes no further. A pointer's click counts at least one and bubbles on to the page's
 * own handlers untouched, so the single-click description, the double-click modal and the
 * touch sheet stay exactly as they were. A pointer press does not focus the button either:
 * a focused button would hold the tile's `:focus-within` strip up after a mouse click, and
 * under a finger it would slide the 22 px strip up behind the touch sheet.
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

  @HostListener('mousedown', ['$event']) onPress(e: MouseEvent): void {
    e.preventDefault();
  }

  @HostListener('click', ['$event']) onClick(e: MouseEvent): void {
    if (e.detail !== 0) return;
    e.stopPropagation();
    this.keyOpen.emit();
  }
}
