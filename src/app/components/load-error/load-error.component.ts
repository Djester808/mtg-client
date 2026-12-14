import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';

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
