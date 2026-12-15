import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { BreakpointsService } from '../shared/breakpoints.service';

export type ToastKind = 'info' | 'success' | 'warn' | 'error';

/** Viewport rectangle the toast stack covers. */
export interface ToastFootprint {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  icon: string;
  durationMs: number;
}

/** How long an error toast stays up: longer than the 3 s default, it usually says what to do. */
export const ERROR_TOAST_MS = 5000;

let nextId = 1;

@Injectable({ providedIn: 'root' })
export class ToastService {
  private _toasts$ = new BehaviorSubject<Toast[]>([]);
  toasts$ = this._toasts$.asObservable();

  /**
   * Where the stack sits on screen, null while empty. A toast floats over the page and cannot
   * reserve room; whatever must stay readable under it (see ClearOfToastsDirective) reads this.
   * Written by the container, which is the only thing that knows the layout.
   */
  readonly footprint = signal<ToastFootprint | null>(null);

  /**
   * Below `$bp-phone` a stack of toasts can be taller than the room a panel has to rise out of
   * its way, so a phone shows one toast at a time, as Material's snackbar does: the newest is
   * up and the rest wait their turn. A waiting toast's clock is stopped, so one that arrives
   * while another is up is never timed out unseen; each gets its full time once it shows.
   */
  private readonly oneAtATime = inject(BreakpointsService).isPhone;
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();

  constructor() {
    // Turning a phone sideways past the breakpoint starts or stops the waiting toasts' clocks.
    effect(() => {
      this.oneAtATime();
      untracked(() => this.runClocks());
    });
  }

  show(message: string, kind: ToastKind = 'info', durationMs = 3000): number {
    const icon = this.iconFor(kind);
    const toast: Toast = { id: nextId++, kind, message, icon, durationMs };
    this._toasts$.next([...this._toasts$.value, toast]);
    this.runClocks();
    return toast.id;
  }

  error(message: string): void {
    this.show(message, 'error', ERROR_TOAST_MS);
  }

  dismiss(id: number): void {
    this.stopClock(id);
    this._toasts$.next(this._toasts$.value.filter((t) => t.id !== id));
    this.runClocks();
  }

  /** Whether the toast at `index` of `count` is waiting for its turn rather than shown. */
  isQueued(index: number, count: number): boolean {
    return this.oneAtATime() && index < count - 1;
  }

  /** Runs the clock of every toast on screen and stops the clock of every toast waiting. */
  private runClocks(): void {
    const toasts = this._toasts$.value;
    toasts.forEach((t, i) => {
      if (this.isQueued(i, toasts.length)) this.stopClock(t.id);
      // durationMs <= 0 means persistent — dismissed only by click.
      else if (t.durationMs > 0 && !this.timers.has(t.id))
        this.timers.set(
          t.id,
          setTimeout(() => this.dismiss(t.id), t.durationMs),
        );
    });
  }

  private stopClock(id: number): void {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
  }

  private iconFor(kind: ToastKind): string {
    return {
      info: '◆',
      success: '✦',
      warn: '⚠',
      error: '✖',
    }[kind];
  }
}
