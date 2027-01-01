import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { BreakpointsService } from '../../shared/breakpoints.service';

/**
 * Wide / Narrow for the deck's Insights drawer (MtgEngine#1159). Below `$bp-nav` the drawer is
 * already a full screen, so there is no button.
 */
@Component({
  selector: 'app-panel-width-button',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!breakpoints.isNavCollapsed()) {
      <button
        type="button"
        class="panel-width"
        [attr.aria-expanded]="wide()"
        (click)="toggle.emit()"
      >
        <i
          class="bi"
          [class.bi-arrows-angle-expand]="!wide()"
          [class.bi-arrows-angle-contract]="wide()"
          aria-hidden="true"
        ></i>
        {{ wide() ? 'Narrow' : 'Wide' }}<span class="sr-only"> panel</span>
      </button>
    }
  `,
  styleUrls: ['./panel-width-button.component.scss'],
})
export class PanelWidthButtonComponent {
  readonly wide = input.required<boolean>();
  readonly toggle = output<void>();
  readonly breakpoints = inject(BreakpointsService);
}
