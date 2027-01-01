import { afterNextRender, ElementRef, inject, Injector } from '@angular/core';
import { BreakpointsService } from '../../shared/breakpoints.service';

export function insightPosition() {
  const injector = inject(Injector);
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const shortLandscape = inject(BreakpointsService).isShortLandscape;
  // The strip and filter tokens can both change height. Correct only the movement
  // left after native scroll anchoring, while focus still belongs to this view.
  return function holdPosition(
    anchor: Element,
    top: number,
    focus: Element,
    replacement?: () => HTMLElement,
  ) {
    afterNextRender(
      () => {
        if (!anchor.isConnected) return;
        if (!focus.matches(':focus')) {
          if (!replacement || document.activeElement !== document.body) return;
          replacement().focus({ preventScroll: true });
        }
        // With the header in a side rail the shell grows and the app scrolls instead.
        const scroller = shortLandscape() ? '.app-content' : '.detail-shell';
        (host.closest('.side-panel-body') ?? host.closest(scroller))?.scrollBy({
          top: anchor.getBoundingClientRect().top - top,
          behavior: 'instant',
        });
      },
      { injector },
    );
  };
}
