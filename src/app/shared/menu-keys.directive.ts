import { DOCUMENT } from '@angular/common';
import {
  AfterViewInit,
  Directive,
  ElementRef,
  EventEmitter,
  HostListener,
  Output,
  inject,
} from '@angular/core';

/**
 * Keyboard model for a popup `role="menu"`: focus the first item on open, Up/Down wrap,
 * Home/End jump, Escape and Tab close. On either close the host hands focus back to the
 * trigger: Escape stays there, and Tab's default action then moves on from it, so focus
 * never starts from an item that is about to be removed.
 * Items are the enabled `menuitem`, `menuitemradio` and `menuitemcheckbox` descendants (a
 * menu that picks one value, like a deck's format, uses radios), read on every key so menus
 * whose items come and go need no wiring.
 */
@Directive({ selector: '[appMenuKeys]', standalone: true })
export class MenuKeysDirective implements AfterViewInit {
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** The menu should close and focus go back to its trigger. */
  @Output() readonly menuClose = new EventEmitter<void>();

  ngAfterViewInit(): void {
    this.items()[0]?.focus({ preventScroll: true });
  }

  @HostListener('keydown', ['$event']) keydown(event: KeyboardEvent): void {
    const items = this.items();
    const i = items.indexOf(this.document.activeElement as HTMLElement);
    const move = (n: number): void => {
      event.preventDefault();
      items[(n + items.length) % items.length]?.focus();
    };
    switch (event.key) {
      case 'ArrowDown':
        return move(i + 1);
      case 'ArrowUp':
        return move(i < 0 ? items.length - 1 : i - 1);
      case 'Home':
        return move(0);
      case 'End':
        return move(items.length - 1);
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        this.menuClose.emit();
        return;
      case 'Tab':
        this.menuClose.emit();
        return;
    }
  }

  private items(): HTMLElement[] {
    return Array.from(
      this.host.nativeElement.querySelectorAll<HTMLElement>(
        ':is([role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]):not([disabled])',
      ),
    );
  }
}
