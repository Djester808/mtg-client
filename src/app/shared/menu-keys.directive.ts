import { enterLayer } from './layer-motion';
import { DOCUMENT } from '@angular/common';
import {
  AfterViewInit,
  Directive,
  ElementRef,
  EventEmitter,
  HostListener,
  Output,
  OnDestroy,
  inject,
} from '@angular/core';

/**
 * Keyboard model for a popup `role="menu"`: focus the first item on open, Up/Down wrap,
 * Home/End jump, Escape and Tab close. On either close the host hands focus back to the
 * trigger: Escape stays there, and Tab's default action then moves on from it, so focus
 * never starts from an item that is about to be removed.
 * Items are the enabled `menuitem`, `menuitemradio` and `menuitemcheckbox` descendants (a
 * menu that picks one value, like a deck's format, uses radios), read on every key so menus
 * whose items come and go need no wiring. Only explicit data-menu-row groups add columns.
 * Moving to a single item (Printing) lands on its only column.
 */
@Directive({ selector: '[appMenuKeys]', standalone: true })
export class MenuKeysDirective implements AfterViewInit, OnDestroy {
  private leave?: () => void;
  ngOnDestroy(): void {
    this.leave?.();
  }
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** The menu should close and focus go back to its trigger. */
  @Output() readonly menuClose = new EventEmitter<void>();

  ngAfterViewInit(): void {
    this.leave = enterLayer(this.host.nativeElement, 'menu');
    this.items()[0]?.focus({ preventScroll: true });
  }

  @HostListener('keydown', ['$event']) keydown(event: KeyboardEvent): void {
    const rows: HTMLElement[][] = [];
    for (const item of this.items()) {
      const group = item.closest('[data-menu-row]');
      const last = rows.at(-1);
      if (group && last && group.contains(last[0])) last.push(item);
      else rows.push([item]);
    }
    const active = this.document.activeElement as HTMLElement;
    const i = rows.findIndex((row) => row.includes(active));
    const row = rows[i];
    const column = row?.indexOf(active) ?? 0;
    const move = (n: number): void => {
      event.preventDefault();
      const target = rows[(n + rows.length) % rows.length];
      (target?.[column] ?? target?.[0])?.focus();
    };
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
        if (row?.length > 1) {
          event.preventDefault();
          row[column + (event.key === 'ArrowRight' ? 1 : -1)]?.focus();
        }
        return;
      case 'ArrowDown':
        return move(i + 1);
      case 'ArrowUp':
        return move(i < 0 ? rows.length - 1 : i - 1);
      case 'Home':
        return move(0);
      case 'End':
        return move(rows.length - 1);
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
