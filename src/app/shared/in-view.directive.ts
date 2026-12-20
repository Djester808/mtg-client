import {
  Directive,
  ElementRef,
  EventEmitter,
  NgZone,
  OnDestroy,
  OnInit,
  Output,
} from '@angular/core';

/**
 * Says whether any part of the host is on screen, clipped by every scroll container it sits in.
 * It emits once when observation starts and then each time the answer changes, inside Angular's
 * zone (the observer's callback runs outside it), so the parent's view updates.
 *
 * The card modal uses it to pin a compact title bar once its art has scrolled out of the sheet
 * (MtgEngine#490).
 */
@Directive({
  selector: '[appInView]',
  standalone: true,
})
export class InViewDirective implements OnInit, OnDestroy {
  @Output() readonly inViewChange = new EventEmitter<boolean>();

  private observer!: IntersectionObserver;

  constructor(
    private readonly el: ElementRef<HTMLElement>,
    private readonly zone: NgZone,
  ) {}

  ngOnInit(): void {
    this.observer = new IntersectionObserver((entries) => {
      const inView = entries[entries.length - 1].isIntersecting;
      this.zone.run(() => this.inViewChange.emit(inView));
    });
    this.observer.observe(this.el.nativeElement);
  }

  ngOnDestroy(): void {
    this.observer.disconnect();
  }
}
