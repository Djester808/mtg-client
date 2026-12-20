import { Directive, ElementRef, Input, NgZone, OnDestroy, OnInit, inject } from '@angular/core';

/**
 * Writes the element's own height, in px, to a custom property on its parent, and keeps it
 * current as the element resizes: `<div class="board-row" appHeightVar="--deck-head-h">`.
 *
 * The deck page pins its board row and, under it, the filter bar, whose offset has to be the
 * row's height. That height is not a constant a stylesheet can hold: larger text, a wider face
 * or a narrower window wraps the row onto more lines (MtgEngine#510), and a hard-coded 74px
 * then let the bar slide 55px over the drawer buttons at 200% text. Only a measurement knows.
 *
 * The observer runs outside Angular: a resize writes one style property and needs no change
 * detection.
 */
@Directive({
  selector: '[appHeightVar]',
  standalone: true,
})
export class HeightVarDirective implements OnInit, OnDestroy {
  /** The custom property to write, e.g. `--deck-head-h`. */
  @Input({ required: true }) appHeightVar!: string;

  private readonly host = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
  private readonly zone = inject(NgZone);
  private readonly ro = new ResizeObserver(() => {
    const height = this.host.getBoundingClientRect().height;
    this.host.parentElement!.style.setProperty(this.appHeightVar, `${height}px`);
  });

  ngOnInit(): void {
    // The border box, the height written: a change to padding alone (the deck's board row
    // pads less on a phone) leaves the content box as it was and would not be reported.
    this.zone.runOutsideAngular(() => this.ro.observe(this.host, { box: 'border-box' }));
  }

  ngOnDestroy(): void {
    this.ro.disconnect();
  }
}
