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
 * The lift, capped at `room`: the content may rise as far as the top edge of its own element
 * and no further, so it never slides under the page header or over the controls above it.
 */
export function boundedLift(lift: number, room: number): number {
  return Math.min(lift, Math.max(0, Math.floor(room)));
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
  private frame = 0;
  private readonly resizes = new ResizeObserver(() => this.apply());
  // The rects are viewport-relative, so a scroll of any container moves the content against
  // the fixed stack. Passive, captured from every scroller, and measured once per frame.
  private readonly onScroll = (): void => {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.apply();
    });
  };

  constructor() {
    this.resizes.observe(this.el);
    // mutation-gate equivalent `false`: the handler never calls preventDefault, so passive only lets the browser scroll without waiting on it.
    document.addEventListener('scroll', this.onScroll, { capture: true, passive: true });
    // apply() reads the footprint signal, so the effect reruns whenever the stack moves.
    effect(() => this.apply());
  }

  ngOnDestroy(): void {
    this.resizes.disconnect();
    document.removeEventListener('scroll', this.onScroll, { capture: true });
    cancelAnimationFrame(this.frame);
  }

  private apply(): void {
    const children = Array.from(this.el.children, (c) => c.getBoundingClientRect());
    // Measured where the content would sit un-lifted, so the result does not chase itself.
    const content = {
      left: Math.min(...children.map((r) => r.left)),
      right: Math.max(...children.map((r) => r.right)),
      bottom: Math.max(...children.map((r) => r.bottom)) + this.lift,
    };
    // The host moves with its content, so the gap between their tops does not depend on the lift.
    const room = Math.min(...children.map((r) => r.top)) - this.el.getBoundingClientRect().top;
    const lift = boundedLift(liftClearOfToasts(content, this.toasts.footprint()), room);
    this.lift = lift;
    this.el.style.translate = lift ? `0 -${lift}px` : '';
  }
}
