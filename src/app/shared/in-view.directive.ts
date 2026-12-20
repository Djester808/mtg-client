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
 * Says whether any part of the host is inside `inViewRoot` (an ancestor; the viewport when
 * null), clipped by every scroll container between them. It emits once when observation starts
 * and then only on a change, inside Angular's zone, so an OnPush parent can mark itself for check.
 *
 * The card modal uses it to pin a compact title bar once its hero has scrolled out of the
 * sheet (MtgEngine#490).
 */
@Directive({
  selector: '[appInView]',
  standalone: true,
})
export class InViewDirective implements OnInit, OnDestroy {
  @Input() inViewRoot: HTMLElement | null = null;
  @Output() readonly inViewChange = new EventEmitter<boolean>();

  private observer?: IntersectionObserver;
  private last?: boolean;

  constructor(
    private readonly el: ElementRef<HTMLElement>,
    private readonly zone: NgZone,
  ) {}

  ngOnInit(): void {
    this.observer = new IntersectionObserver(
      (entries) => {
        const inView = entries[entries.length - 1].isIntersecting;
        if (inView === this.last) return;
        this.last = inView;
        this.zone.run(() => this.inViewChange.emit(inView));
      },
      { root: this.inViewRoot },
    );
    this.observer.observe(this.el.nativeElement);
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }
}
