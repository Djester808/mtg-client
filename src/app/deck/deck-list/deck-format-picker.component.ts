import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { SelectMenuComponent } from '../../components/select-menu/select-menu.component';
import { DECK_FORMATS } from '../deck-formats';

/** The formats a deck can be given here; the empty value is no format. */
const NO_FORMAT = 'No format';
const formatOptions = (label: string) => [{ value: '', label }, ...DECK_FORMATS];

/**
 * A deck's Format, chosen in the New Deck, Import Deck and Set Format dialogs: the app's own
 * dropdown, because ten choices are a list and not a row of buttons (MtgEngine#844). The dialog
 * owns the value and hears a choice through `valueChange`.
 */
@Component({
  selector: 'app-deck-format-picker',
  standalone: true,
  imports: [SelectMenuComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./deck-format-picker.component.scss'],
  template: `
    <app-select-menu
      ariaLabel="Format"
      [options]="options"
      [value]="value"
      [placeholder]="unlisted"
      [disabled]="disabled"
      (valueChange)="valueChange.emit($event || null)"
    ></app-select-menu>
  `,
})
export class DeckFormatPickerComponent {
  options = formatOptions(NO_FORMAT);
  @Input() set emptyLabel(label: string) {
    this.options = formatOptions(label);
  }
  /** The format on now; `null`, nothing at all and an empty string are all no format. */
  @Input({ transform: (v: string | null | undefined) => v ?? '' }) value = '';
  @Input() disabled = false;
  @Output() readonly valueChange = new EventEmitter<string | null>();

  /**
   * A deck can carry a format that is not offered (any string the API stored). No row is checked
   * then, and the button shows that format's own name.
   */
  get unlisted(): string {
    return this.value ? this.value[0].toUpperCase() + this.value.slice(1) : NO_FORMAT;
  }
}
