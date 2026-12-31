import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { BreakpointsService } from '../shared/breakpoints.service';

export type ToastKind = 'info' | 'success' | 'warn' | 'error';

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
   * The standing status line under the navbar, or null. A state that lasts (no connection)
   * goes here rather than into a persistent toast: the line is part of the shell and moves
   * the page down, where a toast floats over the page header (MtgEngine#152).
   */
  private readonly _status = signal<string | null>(null);
  readonly status = this._status.asReadonly();

  /**
   * Below `$bp-phone` the stack sits at the top, under the navbar, over the page header; a
   * stack of toasts there would bury the header, so a phone shows one toast at a time, as
   * Material's snackbar does: the newest is up and the rest wait their turn. A waiting toast's clock is stopped, so one that arrives
   * while another is up is never timed out unseen; each gets its full time once it shows.
   */
  private readonly breakpoints = inject(BreakpointsService);
  // A phone held sideways is wide and short: a stack there ran off the top (MtgEngine#1066).
  private readonly oneAtATime = (): boolean =>
    this.breakpoints.isPhone() || !!this.breakpoints.isShortViewport?.();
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

  /** Shows `message` unless it is already up: a second press says nothing new. */
  showOnce(message: string): void {
    if (!this._toasts$.value.some((t) => t.message === message)) this.show(message, 'info');
  }

  /** Puts `message` on the status line, or takes the line down with null. */
  setStatus(message: string | null): void {
    this._status.set(message);
  }

  error(message: string): void {
    this.show(message, 'error', ERROR_TOAST_MS);
  }

  dismiss(id: number): void {
    this.stopClock(id);
    this._toasts$.next(this._toasts$.value.filter((t) => t.id !== id));
    this.runClocks();
  }

  /** Takes down the toasts whose message begins with `start`, shown or waiting, and no other. */
  dismissStarting(start: string): void {
    for (const toast of this._toasts$.value)
      if (toast.message.startsWith(start)) this.dismiss(toast.id);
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
