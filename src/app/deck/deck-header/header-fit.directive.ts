import {
  AfterContentInit,
  ContentChildren,
  Directive,
  ElementRef,
  OnDestroy,
  QueryList,
  inject,
} from '@angular/core';

/** Only whole tags or filters fit in a row. Measure the actual labels, including
 * the suffix for each possible cut. Hidden parts keep their intrinsic width outside
 * the flow, so one observer also handles font changes without resizing its inputs. */
@Directive({ selector: '[appHeaderFit]', standalone: true })
export class HeaderFitDirective implements AfterContentInit, OnDestroy {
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

  fit(): void {
    const parts = this.parts.map((p) => p.nativeElement);
    const room = this.host.getBoundingClientRect().width;
    // Alternate remaining-count and item, ending with Add tag or Clear all.
    const gap = parseFloat(getComputedStyle(this.host).columnGap);
    const optional = this.host.hasAttribute('fitOptionalEnd');
    const last = parts.length - 1;
    const widths = parts.map((part) => part.getBoundingClientRect().width);
    let used = 0;
    let cut = optional ? -1 : 0;
    let clear = false;
    for (let i = 0; i <= last; i += 2) {
      // A header always ends with a label. A filter row can use its last gap
      // for Clear all only after fitting the most chips and any remaining count.
      const end = optional && i === last ? used - gap : used + widths[i];
      if (end <= room) {
        cut = i;
        clear = optional && end + gap + widths[last] <= room;
      }
      if (i < last) used += widths[i + 1] + gap;
    }
    parts.forEach((part, i) => {
      const show = optional && i === last ? clear : i % 2 ? i < cut : i === cut;
      part.classList.toggle('is-spare', !show);
    });
  }
}
