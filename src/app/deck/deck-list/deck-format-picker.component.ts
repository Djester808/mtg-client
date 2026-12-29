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
  // "Commander" and "Oathbreaker" must not break inside the word: the dropdown's 240 px cap grows
  // with the text, and in a dialog too narrow for them (320 px at 200%) the letters shrink to
  // fit. At 100% the size is the field's own 16 px. It never passes the dialog's width.
  styles: `
    :host {
      display: block;
      container-type: inline-size;
    }
    app-select-menu {
      display: flex;
      --asm-button-max: calc(240px * var(--text-scale, 1));
    }
    @container (max-width: 280px) {
      /* Doubled class: it must outweigh the dropdown's own field rule. */
      :host ::ng-deep app-select-menu button.asm-btn.asm-btn[aria-expanded] {
        font-size: min(calc(16px * var(--text-scale, 1)), 10.5cqi);
      }
    }
  `,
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
