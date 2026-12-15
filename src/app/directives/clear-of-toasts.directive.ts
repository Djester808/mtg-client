import { Directive, ElementRef, OnDestroy, effect, inject } from '@angular/core';
import { ToastFootprint, ToastService } from '../services/toast.service';

/** Space left between the lifted content and the toast under it. */
export const TOAST_CLEARANCE_PX = 8;

/**
 * How far content spanning `content` must rise so it ends above `toast`, or 0 when it does not
 * share horizontal ground with the stack (a centred panel on a desktop, a stack in the corner).
 */
export function liftClearOfToasts(
  content: Pick<ToastFootprint, 'left' | 'right' | 'bottom'>,
  toast: ToastFootprint | null,
  clearance = TOAST_CLEARANCE_PX,
): number {
  if (!toast) return 0;
  const sharesColumns = content.left < toast.right && toast.left < content.right;
  if (!sharesColumns || content.bottom <= toast.top) return 0;
  return Math.ceil(content.bottom - toast.top + clearance);
}

/**
 * Keeps an element's content out from under the toast stack. A toast floats over the page, so
 * it cannot make room; an element that must stay readable (the "did not load" recovery text
 * and its retry) rises just far enough to end above it, and settles back when the toasts go.
 *
 * It measures the element's children, not its box, so padding that exists only to centre the
 * content never counts as covered ground. It moves the element with `translate`, which does
 * not change layout, so nothing around it jumps.
 */
@Directive({ selector: '[appClearOfToasts]', standalone: true })
export class ClearOfToastsDirective implements OnDestroy {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly toasts = inject(ToastService);
  private lift = 0;
  private readonly resizes = new ResizeObserver(() => this.apply());

  constructor() {
    this.resizes.observe(this.el);
    // apply() reads the footprint signal, so the effect reruns whenever the stack moves.
    effect(() => this.apply());
  }

  ngOnDestroy(): void {
    this.resizes.disconnect();
  }

  private apply(): void {
    const children = Array.from(this.el.children, (c) => c.getBoundingClientRect());
    // Measured where the content would sit un-lifted, so the result does not chase itself.
    const content = {
      left: Math.min(...children.map((r) => r.left)),
      right: Math.max(...children.map((r) => r.right)),
      bottom: Math.max(...children.map((r) => r.bottom)) + this.lift,
    };
    const lift = liftClearOfToasts(content, this.toasts.footprint());
    this.lift = lift;
    this.el.style.translate = lift ? `0 -${lift}px` : '';
  }
}
