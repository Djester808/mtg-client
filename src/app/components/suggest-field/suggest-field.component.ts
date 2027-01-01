import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  ViewChild,
} from '@angular/core';
import { anchorList } from '../../shared/anchor-list';

/**
 * A free text field that offers what has been used before: a tag that exists, or a new one.
 * It replaces a `<datalist>` (MtgEngine#889). The list opens on what is typed, or on Arrow
 * Down, never on a click or on focus. Enter takes the row the arrows are on; with no such row
 * it is left to the form. Escape closes the list and keeps the text.
 */
@Component({
  selector: 'app-suggest-field',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './suggest-field.component.html',
  styleUrls: ['./suggest-field.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SuggestFieldComponent implements OnChanges, OnDestroy {
  private static count = 0;
  readonly listId = 'suggest-' + ++SuggestFieldComponent.count;
  /** The id a host's `<label for>` names. */
  @Input() inputId = this.listId + '-input';
  @Input() name = '';
  @Input() value = '';
  @Input() options: readonly string[] = [];
  /** More rows are on their way: the ones last shown stay until they come. */
  @Input() loading = false;
  /** Why there are no rows, said under the field. */
  @Input() failed = '';
  /** Names the list. */
  @Input() listName = 'Suggestions';
  @Input() placeholder = '';
  @Input() maxLength: number | null = null;
  @Input() disabled = false;
  @Output() readonly valueChange = new EventEmitter<string>();

  @ViewChild('field', { static: true }) private field!: ElementRef<HTMLInputElement>;
  private popup?: HTMLElement;
  private known: readonly string[] = [];
  open = false;
  active = -1;

  @ViewChild('list') set list(ref: ElementRef<HTMLElement> | undefined) {
    if (ref?.nativeElement === this.popup) return;
    this.popup = ref?.nativeElement;
    document.removeEventListener('scroll', this.refit, true);
    if (!ref) return;
    // The dialog's body scrolls on its own, and scroll does not bubble.
    document.addEventListener('scroll', this.refit, true);
    this.fit();
    if (ref.nativeElement.isConnected) ref.nativeElement.showPopover();
  }

  private readonly refit = (event?: Event) => {
    if (event?.target !== this.popup) this.fit();
  };

  fit(): void {
    if (this.popup) anchorList(this.field.nativeElement, this.popup);
  }

  ngOnChanges(): void {
    // A list that has not arrived holds nothing.
    if (this.options?.length || !this.loading) this.known = this.options ?? [];
    if (this.disabled) this.close();
  }

  get rows(): string[] {
    if (!this.open) return [];
    const typed = this.value.trim().toLowerCase();
    return this.known.filter((row) => row.toLowerCase().includes(typed));
  }

  edit(value: string): void {
    this.value = value;
    this.active = -1;
    this.open = !!value.trim();
    this.valueChange.emit(value);
  }

  pick(row: string): void {
    this.edit(row);
    this.close();
  }

  close(): void {
    this.open = false;
    this.active = -1;
  }

  key(event: KeyboardEvent): void {
    if (event.isComposing) return;
    const rows = this.rows;
    if (event.key === 'Escape') {
      // An open list spends the key, so the dialog round it stays.
      if (rows.length) {
        event.preventDefault();
        event.stopPropagation();
      }
      this.close();
    } else if (event.key === 'Enter') {
      if (rows[this.active] !== undefined) {
        event.preventDefault();
        this.pick(rows[this.active]);
      } else this.close();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.open = true;
      const count = this.rows.length;
      if (!count) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      this.active = this.active < 0 && step < 0 ? count - 1 : (this.active + step + count) % count;
      this.popup
        ?.querySelectorAll('[role=option]')
        [this.active]?.scrollIntoView({ block: 'nearest' });
    }
  }

  ngOnDestroy(): void {
    document.removeEventListener('scroll', this.refit, true);
  }
}
