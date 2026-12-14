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
 * Home/End jump, Escape closes and hands focus back to the trigger, Tab closes.
 * Items are the enabled `[role="menuitem"]` descendants, read on every key so menus whose
 * items come and go need no wiring.
 */
@Directive({ selector: '[appMenuKeys]', standalone: true })
export class MenuKeysDirective implements AfterViewInit {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Emits `true` when the close should return focus to the trigger (Escape). */
  @Output() readonly menuClose = new EventEmitter<boolean>();

  ngAfterViewInit(): void {
    this.items()[0]?.focus({ preventScroll: true });
  }

  @HostListener('keydown', ['$event']) keydown(event: KeyboardEvent): void {
    const items = this.items();
    const i = items.indexOf(document.activeElement as HTMLElement);
    const move = (n: number): void => {
      event.preventDefault();
      items[(n + items.length) % items.length]?.focus();
    };
    switch (event.key) {
      case 'ArrowDown':
        return move(i + 1);
      case 'ArrowUp':
        return move(i - 1);
      case 'Home':
        return move(0);
      case 'End':
        return move(items.length - 1);
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        this.menuClose.emit(true);
        return;
      case 'Tab':
        this.menuClose.emit(false);
        return;
    }
  }

  private items(): HTMLElement[] {
    return Array.from(
      this.host.nativeElement.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'),
    );
  }
}
