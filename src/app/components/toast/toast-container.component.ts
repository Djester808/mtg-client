import { Component, ChangeDetectionStrategy } from '@angular/core';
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
    <div class="toast-stack" role="status" aria-atomic="false" aria-relevant="additions">
      <div
        *ngFor="let t of toastService.toasts$ | async; trackBy: trackById"
        class="toast"
        [ngClass]="t.kind"
        [class.is-persistent]="t.durationMs <= 0"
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
export class ToastContainerComponent {
  constructor(public toastService: ToastService) {}
  trackById(_: number, t: Toast): number {
    return t.id;
  }
}
