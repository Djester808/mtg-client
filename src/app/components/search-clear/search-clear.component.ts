import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';

/**
 * The one clear button a search field draws inside its right edge (MtgEngine#601, #616). Home,
 * the card search panel and the shared `app-search-input` each had their own: a `<span>`, a
 * 14 px button and a 20 px one, two of them without a ring. This one is a `--ctl-h` square
 * (36 px with a mouse, 44 px on touch or a phone) named "Clear search", and it puts the caret
 * back in the field it emptied, so the next word can be typed at once.
 *
 * The host owns the value: it empties it on `cleared`. The host also places the element.
 */
@Component({
  selector: 'app-search-clear',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="search-clear"
      aria-label="Clear search"
      title="Clear search"
      (click)="clear()"
    >
      <i class="bi bi-x-lg" aria-hidden="true"></i>
    </button>
  `,
  styleUrls: ['./search-clear.component.scss'],
})
export class SearchClearComponent {
  /** The field this button empties; focus returns to it. */
  @Input({ required: true }) field!: HTMLInputElement;

  /** Pressed: the host empties its value. */
  @Output() cleared = new EventEmitter<void>();

  clear(): void {
    this.cleared.emit();
    this.field.focus();
  }
}
