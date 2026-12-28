import { Directive, HostBinding, Input, OnChanges, OnDestroy, signal } from '@angular/core';
import { waitMs } from '../../utils/http-error.utils';

/** Holds a Retry for as long as the failure message asks the reader to wait. */
export class RetryHold {
  readonly held = signal(false);
  private timer?: ReturnType<typeof setTimeout>;

  start(message: string): void {
    this.stop();
    const ms = waitMs(message);
    this.held.set(ms > 0);
    if (ms) this.timer = setTimeout(() => this.held.set(false), ms);
  }

  stop(): void {
    clearTimeout(this.timer);
  }
}

/**
 * The same hold on a Retry that is not an `app-load-error` (a one-line status strip):
 * `[appRetryHold]="message" #hold="retryHold" (click)="hold.held() || retry()"`.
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
