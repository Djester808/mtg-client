import { Injectable, signal } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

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

  show(message: string, kind: ToastKind = 'info', durationMs = 3000): number {
    const icon = this.iconFor(kind);
    const toast: Toast = { id: nextId++, kind, message, icon, durationMs };
    this._toasts$.next([...this._toasts$.value, toast]);
    // durationMs <= 0 means persistent — dismissed only by click.
    if (durationMs > 0) setTimeout(() => this.dismiss(toast.id), durationMs);
    return toast.id;
  }

  error(message: string): void {
    this.show(message, 'error', ERROR_TOAST_MS);
  }

  dismiss(id: number): void {
    this._toasts$.next(this._toasts$.value.filter((t) => t.id !== id));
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
