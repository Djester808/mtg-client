import { Directive, HostBinding, Input, OnChanges, OnDestroy, signal } from '@angular/core';
import { waitMs, waitOver } from '../../utils/http-error.utils';

/** Holds a Retry for as long as the failure message asks the reader to wait. */
export class RetryHold {
  readonly held = signal(false);
  /** The message to show: once the wait is over it says so instead of naming the wait. */
  readonly text = signal('');
  private timer?: ReturnType<typeof setTimeout>;

  /** `ended` runs when a wait that was running finishes, for a one-time announcement. */
  start(message: string, ended?: () => void): void {
    this.stop();
    const ms = waitMs(message);
    this.held.set(ms > 0);
    this.text.set(ms > 0 ? message : waitOver(message));
    if (ms > 0)
      this.timer = setTimeout(() => {
        this.held.set(false);
        this.text.set(waitOver(message));
        ended?.();
      }, ms);
  }

  stop(): void {
    clearTimeout(this.timer);
  }
}

/**
 * The same hold on a Retry that is not an `app-load-error` (a one-line status strip):
 * `[appRetryHold]="message" #hold="retryHold" (click)="hold.held() || retry()"`, with
 * `hold.text()` as the message shown.
 */
@Directive({
  selector: '[appRetryHold]',
  standalone: true,
  exportAs: 'retryHold',
})
export class RetryHoldDirective implements OnChanges, OnDestroy {
  @Input('appRetryHold') message = '';
  private readonly hold = new RetryHold();
  readonly held = this.hold.held;
  readonly text = this.hold.text;

  @HostBinding('attr.aria-disabled') get ariaDisabled(): 'true' | null {
    return this.held() ? 'true' : null;
  }

  ngOnChanges(): void {
    this.hold.start(this.message);
  }

  ngOnDestroy(): void {
    this.hold.stop();
  }
}
