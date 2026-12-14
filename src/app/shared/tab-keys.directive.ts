import { DOCUMENT } from '@angular/common';
import { Directive, ElementRef, HostListener, inject } from '@angular/core';

/**
 * Keyboard model for a `role="tablist"`: Left/Right move to the previous/next tab and wrap,
 * Home/End jump to the ends. Selection follows focus, so the moved-to tab is clicked and the
 * host's own (click) handler selects it; nothing else needs wiring.
 * The host owns the state: it binds aria-selected, and keeps one tab in the Tab order (the
 * selected one has tabindex 0, the rest -1).
 * Tabs are the enabled `[role="tab"]` descendants, read on every key.
 */
@Directive({ selector: '[appTabKeys]', standalone: true })
export class TabKeysDirective {
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  @HostListener('keydown', ['$event']) keydown(event: KeyboardEvent): void {
    const tabs = Array.from(
      this.host.nativeElement.querySelectorAll<HTMLElement>('[role="tab"]:not([disabled])'),
    );
    const i = tabs.indexOf(this.document.activeElement as HTMLElement);
    if (i < 0) return;
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
        next = (i + 1) % tabs.length;
        break;
      case 'ArrowLeft':
        next = (i - 1 + tabs.length) % tabs.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = tabs.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    tabs[next].focus();
    tabs[next].click();
  }
}
