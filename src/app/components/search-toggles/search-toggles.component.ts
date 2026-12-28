import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { SEARCH_OPTIONS } from '../collection-filters/filter-tokens';

/**
 * The three match toggles of a card search field: match case, whole word, regular expression
 * (MtgEngine#601). Home and the card search panel draw the same three, so they are drawn once:
 * each is a `--ctl-h` square (36 px with a mouse, 44 px on touch or a phone), named for what it
 * does because `Aa`, `\b` and `.*` are not names, and `aria-pressed` carries its state, which
 * is also the state drawn. They are independent switches, not one choice of three.
 *
 * Build asks for the collection search's signs and names (`Aa`, an underlined `ab`, `.*`), taken
 * from that search's own list (MtgEngine#853).
 */
@Component({
  selector: 'app-search-toggles',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="search-flag-btn"
      [attr.aria-pressed]="matchCase"
      (click)="matchCaseToggled.emit()"
      [attr.aria-label]="names[0]"
      [title]="names[0]"
    >
      Aa
    </button>
    <button
      type="button"
      class="search-flag-btn"
      [attr.aria-pressed]="matchWord"
      (click)="matchWordToggled.emit()"
      [attr.aria-label]="names[1]"
      [title]="names[1]"
    >
      @if (collection) {
        <span class="word">{{ options[1].symbol }}</span>
      } @else {
        \\b
      }
    </button>
    <button
      type="button"
      class="search-flag-btn"
      [attr.aria-pressed]="useRegex"
      (click)="useRegexToggled.emit()"
      [attr.aria-label]="names[2]"
      [title]="names[2]"
    >
      .*
    </button>
  `,
  styleUrls: ['./search-toggles.component.scss'],
})
export class SearchTogglesComponent {
  readonly options = SEARCH_OPTIONS;
  @Input() matchCase = false;
  @Input() matchWord = false;
  @Input() useRegex = false;
  @Input() collection = false;

  get names(): readonly string[] {
    return this.collection
      ? this.options.map((option) => option.label)
      : ['Match case', 'Match whole word', 'Use regular expression'];
  }

  @Output() matchCaseToggled = new EventEmitter<void>();
  @Output() matchWordToggled = new EventEmitter<void>();
  @Output() useRegexToggled = new EventEmitter<void>();
}
