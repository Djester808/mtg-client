import { Directive, ElementRef, HostListener, inject } from '@angular/core';

/**
 * A press catches a sliding panel (MtgEngine#1198). A press is a click only when it is let go
 * on the control it started on, and a panel still sliding in takes its controls from under
 * the pointer. So the panel's own motion waits from the press to its release.
 */
@Directive({ selector: '[appPressHolds]', standalone: true })
export class PressHoldsDirective {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  @HostListener('pointerdown')
  hold(): void {
    const held = this.host.nativeElement.getAnimations().filter((a) => a.playState === 'running');
    if (!held.length) return;
    held.forEach((a) => a.pause());
    const release = () => {
      held.forEach((a) => a.play());
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
    };
    // The click follows pointerup in the same task, before the next frame moves anything.
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
  }
}
