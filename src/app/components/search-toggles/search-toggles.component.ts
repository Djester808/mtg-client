import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';

/**
 * The three match toggles of a card search field: match case, whole word, regular expression
 * (MtgEngine#601). Home and the card search panel draw the same three, so they are drawn once:
 * each is a `--ctl-h` square (36 px with a mouse, 44 px on touch or a phone), named for what it
 * does because `Aa`, `\b` and `.*` are not names, and `aria-pressed` carries its state, which
 * is also the state drawn. They are independent switches, not one choice of three.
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
      aria-label="Match case"
      title="Match case"
    >
      Aa
    </button>
    <button
      type="button"
      class="search-flag-btn"
      [attr.aria-pressed]="matchWord"
      (click)="matchWordToggled.emit()"
      aria-label="Match whole word"
      title="Match whole word"
    >
      \\b
    </button>
    <button
      type="button"
      class="search-flag-btn"
      [attr.aria-pressed]="useRegex"
      (click)="useRegexToggled.emit()"
      aria-label="Use regular expression"
      title="Use regular expression"
    >
      .*
    </button>
  `,
  styleUrls: ['./search-toggles.component.scss'],
})
export class SearchTogglesComponent {
  @Input() matchCase = false;
  @Input() matchWord = false;
  @Input() useRegex = false;

  @Output() matchCaseToggled = new EventEmitter<void>();
  @Output() matchWordToggled = new EventEmitter<void>();
  @Output() useRegexToggled = new EventEmitter<void>();
}
