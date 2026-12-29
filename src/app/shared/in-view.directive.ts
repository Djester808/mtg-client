import {
  Directive,
  ElementRef,
  EventEmitter,
  Input,
  NgZone,
  OnDestroy,
  OnInit,
  Output,
} from '@angular/core';

/**
 * Says whether the host is on screen, clipped by every scroll container it sits in: any part of
 * it, or at least `inViewRatio` of it. It emits once when observation starts and then each time
 * the answer changes, inside Angular's zone (the observer's callback runs outside it), so the
 * parent's view updates.
 *
 * The card modal uses it to pin a compact title bar once the title bar's name has scrolled out
 * of the sheet (MtgEngine#490, #1013).
 */
@Directive({
  selector: '[appInView]',
  standalone: true,
})
export class InViewDirective implements OnInit, OnDestroy {
  /** The share of the host that must be on screen to count as in view. Unset: any part. */
  @Input() inViewRatio?: number;
  @Output() readonly inViewChange = new EventEmitter<boolean>();

  private observer!: IntersectionObserver;

  constructor(
    private readonly el: ElementRef<HTMLElement>,
    private readonly zone: NgZone,
  ) {}

  ngOnInit(): void {
    const ratio = this.inViewRatio;
    this.observer = new IntersectionObserver(
      (entries) => {
        const last = entries[entries.length - 1];
        const inView = ratio === undefined ? last.isIntersecting : last.intersectionRatio >= ratio;
        this.zone.run(() => this.inViewChange.emit(inView));
      },
      { threshold: ratio ?? 0 },
    );
    this.observer.observe(this.el.nativeElement);
  }

  ngOnDestroy(): void {
    this.observer.disconnect();
  }
}
