import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TabKeysDirective } from '../../shared/tab-keys.directive';
import { COLOR_MODES, ColorMode } from '../../utils/color-filter';

@Component({
  selector: 'app-color-mode',
  standalone: true,
  imports: [CommonModule, TabKeysDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./color-mode.component.scss'],
  template: `
    <div
      role="radiogroup"
      aria-label="Color matching"
      appTabKeys
      [style.--seg-count]="modes.length"
      [style.--seg-index]="modes.indexOf(mode)"
    >
      <span class="ctl-seg-thumb" aria-hidden="true"></span>
      <button
        type="button"
        *ngFor="let choice of modes"
        role="radio"
        [attr.aria-checked]="choice === mode"
        [attr.tabindex]="choice === mode ? 0 : -1"
        (click)="modeChange.emit(choice)"
      >
        {{ choice | titlecase }}
      </button>
    </div>
    <small>{{ notes[mode] }}</small>
  `,
})
export class ColorModeComponent {
  @Input({ required: true }) mode!: ColorMode;
  @Output() modeChange = new EventEmitter<ColorMode>();
  readonly modes = COLOR_MODES;
  readonly notes = {
    includes: 'Every picked color, plus any others.',
    only: 'Any of your colors, no others.',
    exactly: 'All your colors, no others.',
  };
}
