import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { NameClampDirective } from '../../shared/name-clamp.directive';

/**
 * The button that opens a clamped tile name in full (MtgEngine#318). It sits under the
 * name in the collection and deck tiles, and only exists while the name is cut.
 */
@Component({
  selector: 'app-name-clamp-toggle',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="name-toggle"
      [attr.aria-expanded]="clamp.expanded()"
      (click)="clamp.toggle()"
    >
      <span class="ctl-toggle-label with-icon" data-reserve="Show full name">
        <span>
          <span>{{ clamp.expanded() ? 'Show less' : 'Show full name' }}</span>
          <i
            class="bi"
            [class.bi-chevron-up]="clamp.expanded()"
            [class.bi-chevron-down]="!clamp.expanded()"
            aria-hidden="true"
          ></i>
        </span>
      </span>
    </button>
  `,
  styleUrls: ['./name-clamp-toggle.component.scss'],
})
export class NameClampToggleComponent {
  @Input({ required: true }) clamp!: NameClampDirective;
}
