import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ClearOfToastsDirective } from '../../directives/clear-of-toasts.directive';

/**
 * A page's "this did not load" state — distinct from its empty state, which says there is
 * nothing here. It takes the empty state's place and footprint, so nothing jumps when one
 * replaces the other, and offers one action: usually a retry.
 *
 * While `busy` the button stays focusable (aria-disabled, not disabled) so a keyboard or
 * screen-reader user who pressed it is not dropped to <body> mid-retry.
 */
@Component({
  selector: 'app-load-error',
  standalone: true,
  imports: [CommonModule],
  // The recovery text and the retry are what the user needs most here: a toast never sits on them.
  hostDirectives: [ClearOfToastsDirective],
  templateUrl: './load-error.component.html',
  styleUrls: ['./load-error.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoadErrorComponent {
  /** What failed, in the page's own words. */
  @Input({ required: true }) heading = '';
  /** How to recover. */
  @Input() message = '';
  @Input() actionLabel = 'Try again';
  /** The action is in flight. */
  @Input() busy = false;
  @Output() action = new EventEmitter<void>();

  press(): void {
    if (!this.busy) this.action.emit();
  }
}
