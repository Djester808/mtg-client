import { Directive, ElementRef, OnDestroy, inject } from '@angular/core';

/** CSS cannot tell that words wrapped, so the label's height says it: its parent wears
 * `is-wrapped` while the label draws more than one line. No work on change detection. */
@Directive({ selector: '[appLabelWrap]', standalone: true })
export class LabelWrapDirective implements OnDestroy {
  private readonly label: HTMLElement = inject(ElementRef<HTMLElement>).nativeElement;
  private readonly sizes = new ResizeObserver(() => {
    const line = parseFloat(getComputedStyle(this.label).lineHeight);
    this.label.parentElement!.classList.toggle('is-wrapped', this.label.offsetHeight > line * 1.5);
  });

  constructor() {
    this.sizes.observe(this.label);
  }

  ngOnDestroy(): void {
    this.sizes.disconnect();
  }
}
