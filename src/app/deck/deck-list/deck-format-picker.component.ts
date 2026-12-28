import { NgFor } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { TabKeysDirective } from '../../shared/tab-keys.directive';
import { DECK_FORMATS } from '../deck-formats';

/** The formats a deck can be given here; `null` is no format. */
const FORMATS: readonly { value: string | null; label: string }[] = [
  { value: null, label: 'None' },
  ...DECK_FORMATS,
];

/**
 * A deck's Format, chosen in the New Deck, Import Deck and Set Format dialogs. One of N, so a
 * radio group (MtgEngine#648): it takes its name from the dialog's label (`labelledBy`), the
 * format on now is the checked radio and the group's one Tab stop, and `appTabKeys` lets all
 * four arrows choose and wrap. The dialog owns the value and hears a choice through
 * `valueChange`.
 */
@Component({
  selector: 'app-deck-format-picker',
  standalone: true,
  imports: [NgFor, TabKeysDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="format-picker" role="radiogroup" [attr.aria-labelledby]="labelledBy" appTabKeys>
      <button
        *ngFor="let format of formats; let i = index"
        type="button"
        role="radio"
        class="format-opt"
        [attr.aria-checked]="value === format.value"
        [attr.tabindex]="i === tabStop ? 0 : -1"
        [disabled]="disabled"
        (click)="valueChange.emit(format.value)"
      >
        {{ format.label }}
      </button>
    </div>
  `,
  styleUrls: ['./deck-format-picker.component.scss'],
})
export class DeckFormatPickerComponent {
  readonly formats = FORMATS;
  /**
   * The format on now; `null`, or nothing at all, is None. An empty string is None too: the
   * three dialogs' pickers checked None on any falsy format before they became this one.
   */
  @Input({ transform: (v: string | null | undefined) => v || null }) value: string | null = null;
  /** The id of the dialog's Format label, which names the group. */
  @Input({ required: true }) labelledBy!: string;
  @Input() disabled = false;
  @Output() readonly valueChange = new EventEmitter<string | null>();

  /**
   * The option Tab reaches: the checked one. A deck can carry a format this picker does not
   * offer (any string the API stored), and then none is checked; the first is the Tab stop so
   * the group is still reachable.
   */
  get tabStop(): number {
    return Math.max(
      this.formats.findIndex((f) => f.value === this.value),
      0,
    );
  }
}
