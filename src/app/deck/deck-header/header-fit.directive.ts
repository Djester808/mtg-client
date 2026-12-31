import {
  AfterContentInit,
  ContentChildren,
  Directive,
  ElementRef,
  Input,
  OnDestroy,
  QueryList,
  inject,
} from '@angular/core';

/** Only whole labels fit in the header. Measure the actual labels, including
 * the suffix for each possible cut. Hidden parts keep their intrinsic width outside
 * the flow, so one observer also handles font changes without resizing its inputs. */
@Directive({ selector: '[appHeaderFit]', standalone: true })
export class HeaderFitDirective implements AfterContentInit, OnDestroy {
  @Input() appHeaderFit: '' | 'label' = '';
  @ContentChildren('fitPart', { descendants: true }) private parts!: QueryList<
    ElementRef<HTMLElement>
  >;
  private readonly host = inject(ElementRef<HTMLElement>).nativeElement;
  private readonly observer = new ResizeObserver(() => this.fit());

  ngAfterContentInit(): void {
    this.observe();
    this.parts.changes.subscribe(() => this.observe());
  }

  ngOnDestroy(): void {
    this.observer.disconnect();
  }

  private observe(): void {
    this.observer.disconnect();
    this.observer.observe(this.host);
    this.parts.forEach((part) => this.observer.observe(part.nativeElement));
  }

  private fit(): void {
    const parts = this.parts.map((p) => p.nativeElement);
    if (this.appHeaderFit === 'label') {
      // A single label has a slot and its natural text box. Neither changes size
      // when the icon takes over, so the same observer can bring the label back.
      const [slot, text] = parts.map((part) => part.getBoundingClientRect());
      this.host.classList.toggle('is-spare', text.width > slot.width || text.height > slot.height);
      return;
    }
    const room = this.host.getBoundingClientRect().width;
    // Alternating remaining-count and tag, ending in the add affordance.
    const gap = parseFloat(getComputedStyle(this.host).columnGap);
    let used = 0;
    let cut = 0;
    for (let i = 0; i < parts.length; i++) {
      const width = parts[i].getBoundingClientRect().width;
      if (i % 2) used += width + gap;
      else if (used + width <= room) cut = i;
    }
    parts.forEach((part, i) => part.classList.toggle('is-spare', i % 2 ? i > cut : i !== cut));
  }
}
