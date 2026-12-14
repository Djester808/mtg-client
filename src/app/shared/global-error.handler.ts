import { ErrorHandler, inject, Injectable, NgZone } from '@angular/core';
import { ERROR_TOAST_MS, ToastService } from '../services/toast.service';

/**
 * An uncaught error used to reach only the console: the page simply stopped doing what was
 * asked, with nothing on screen to say why. This keeps Angular's own logging and also tells
 * the person, once per burst — an error inside change detection can repeat on every pass,
 * and a stack of identical toasts would bury the page it is meant to explain.
 */
@Injectable()
export class GlobalErrorHandler extends ErrorHandler {
  private readonly toasts = inject(ToastService);
  private readonly zone = inject(NgZone);
  /** While an error toast is still up, the next error adds nothing. */
  private quietUntil = 0;

  override handleError(error: unknown): void {
    super.handleError(error);
    const now = Date.now();
    if (now < this.quietUntil) return;
    this.quietUntil = now + ERROR_TOAST_MS;
    // Errors can arrive from outside Angular (a raw listener, a third-party callback); the
    // toast only renders if it is added inside the zone.
    this.zone.run(() =>
      this.toasts.error('Something went wrong. If the page stops responding, reload it.'),
    );
  }
}
