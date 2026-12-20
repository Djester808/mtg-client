import { DOCUMENT } from '@angular/common';
import {
  Directive,
  ElementRef,
  HostListener,
  NgZone,
  OnDestroy,
  OnInit,
  inject,
} from '@angular/core';

/** Each tab starts below the one before it ends: the row is a column. */
function inColumn(tabs: HTMLElement[]): boolean {
  return tabs.every(
    (tab, k) => k === 0 || tab.offsetTop >= tabs[k - 1].offsetTop + tabs[k - 1].offsetHeight,
  );
}

/**
 * Keyboard model for a `role="tablist"`: Left/Right move to the previous/next tab and wrap,
 * Home/End jump to the ends. Selection follows focus, so the moved-to tab is clicked and the
 * host's own (click) handler selects it; nothing else needs wiring.
 * The host owns the state: it binds aria-selected, and keeps one tab in the Tab order (the
 * selected one has tabindex 0, the rest -1).
 * Tabs are the enabled `[role="tab"]` descendants, read on every key.
 *
 * The same model serves a `role="radiogroup"` (MtgEngine#577): its `[role="radio"]` options move
 * and select the same way, selection following focus, with the host binding aria-checked and
 * the roving tabindex. A radio group also answers Down and Up, as the WAI-ARIA radio pattern
 * asks. A tab row answers them only once it has reflowed to one tab a line (the seat sheet at
 * large text, MtgEngine#606): its tabs then run down the screen, not across it. So that a
 * screen reader names the arrows that move it, the directive keeps a tablist host's
 * `aria-orientation` in step with its layout: `vertical` while its tabs sit one a line, else
 * `horizontal`. The observer runs outside Angular: a resize writes one attribute.
 */
@Directive({ selector: '[appTabKeys]', standalone: true })
export class TabKeysDirective implements OnInit, OnDestroy {
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly zone = inject(NgZone);
  // A row that reflows changes height, so watching the host sees every change of direction.
  private readonly resize = new ResizeObserver(() => this.syncOrientation());

  ngOnInit(): void {
    this.zone.runOutsideAngular(() => this.resize.observe(this.host.nativeElement));
  }

  ngOnDestroy(): void {
    this.resize.disconnect();
  }

  private tabs(): HTMLElement[] {
    return Array.from(
      this.host.nativeElement.querySelectorAll<HTMLElement>(
        '[role="tab"]:not([disabled]), [role="radio"]:not([disabled])',
      ),
    );
  }

  private syncOrientation(): void {
    const host = this.host.nativeElement;
    if (host.getAttribute('role') !== 'tablist') return;
    host.setAttribute('aria-orientation', inColumn(this.tabs()) ? 'vertical' : 'horizontal');
  }

  @HostListener('keydown', ['$event']) keydown(event: KeyboardEvent): void {
    const tabs = this.tabs();
    const i = tabs.indexOf(this.document.activeElement as HTMLElement);
    if (i < 0) return;
    const vertical = (): boolean => tabs[i].getAttribute('role') === 'radio' || inColumn(tabs);
    let next: number;
    switch (event.key) {
      case 'ArrowDown':
        if (!vertical()) return;
        next = (i + 1) % tabs.length;
        break;
      case 'ArrowUp':
        if (!vertical()) return;
        next = (i - 1 + tabs.length) % tabs.length;
        break;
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
