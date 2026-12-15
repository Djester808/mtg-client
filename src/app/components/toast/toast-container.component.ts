import {
  AfterViewInit,
  Component,
  ChangeDetectionStrategy,
  ElementRef,
  OnDestroy,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { animate, style, transition, trigger } from '@angular/animations';
import { ToastService, Toast } from '../../services/toast.service';

@Component({
  selector: 'app-toast-container',
  standalone: true,
  imports: [CommonModule],
  template: `
    <!-- The stack is the live region, present before any toast: a region inserted together
         with its text, as each toast used to be, is not announced. role="status" is atomic by
         default, which would re-read every toast still up (a persistent offline notice, say)
         each time another arrives, so only the toast just added is read.
         Errors stay polite like the rest: the global error toast fires at any moment and asks
         for nothing at once, and a second, assertive region would split the stack's order. -->
    <!-- A toast waiting its turn on a phone is in the stack but out of sight, so it is read
         when it arrives, like every other, and not read a second time when it shows. -->
    <div class="toast-stack" role="status" aria-atomic="false" aria-relevant="additions">
      <div
        *ngFor="
          let t of toastService.toasts$ | async;
          trackBy: trackById;
          let i = index;
          let n = count
        "
        class="toast"
        [ngClass]="t.kind"
        [class.is-persistent]="t.durationMs <= 0"
        [class.is-queued]="toastService.isQueued(i, n)"
        [@toastAnim]
        (click)="toastService.dismiss(t.id)"
      >
        <span class="toast-icon" aria-hidden="true">{{ t.icon }}</span>
        <span class="toast-msg">{{ t.message }}</span>
      </div>
    </div>
  `,
  styleUrls: ['./toast-container.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  animations: [
    trigger('toastAnim', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateX(32px)' }),
        animate(
          '180ms cubic-bezier(0.34,1.2,0.64,1)',
          style({ opacity: 1, transform: 'translateX(0)' }),
        ),
      ]),
      transition(':leave', [
        animate('150ms ease', style({ opacity: 0, transform: 'translateX(32px)' })),
      ]),
    ]),
  ],
})
export class ToastContainerComponent implements AfterViewInit, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private resizes?: ResizeObserver;

  constructor(public toastService: ToastService) {}

  trackById(_: number, t: Toast): number {
    return t.id;
  }

  /** Tells the service where the stack is, so a panel that must stay readable can clear it. */
  ngAfterViewInit(): void {
    const el = this.host.nativeElement;
    this.publish(el);
    this.resizes = new ResizeObserver(() => this.publish(el));
    this.resizes.observe(el);
  }

  ngOnDestroy(): void {
    this.resizes?.disconnect();
    this.toastService.footprint.set(null);
  }

  private publish(el: HTMLElement): void {
    const { left, top, right, bottom, height } = el.getBoundingClientRect();
    this.toastService.footprint.set(height > 0 ? { left, top, right, bottom } : null);
  }
}
