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
 * Down, never on a click or on focus, and only while it has something to offer. Enter takes the
 * row the arrows are on; with no such row it is left to the form, except once after an answer
 * took the marked row away. Escape closes the list and keeps the text.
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
  /** The failure last told, kept while the next lookup runs so the window does not jump. */
  problem = '';
  open = false;
  /** The marked row's name: an answer may move the rows, and Enter must take what was marked. */
  private marked: string | null = null;
  /** The marked row went with an answer: the Enter meant for it must not save the text. */
  private lost = false;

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
    if (this.failed || !this.loading) this.problem = this.failed;
    // A list that has not arrived holds nothing.
    if (this.options?.length || !this.loading) this.known = this.options ?? [];
    if (this.marked !== null && !this.rows.includes(this.marked)) {
      this.marked = null;
      this.lost = true;
    }
    if (this.disabled) this.close();
  }

  /** The names that start with the text, as the server answers. None if the text is the only one. */
  get rows(): string[] {
    if (!this.open) return [];
    const typed = this.value.trim().toLowerCase();
    const rows = this.known.filter((row) => row.toLowerCase().startsWith(typed));
    return rows.length === 1 && rows[0].toLowerCase() === typed ? [] : rows;
  }

  get active(): number {
    return this.marked === null ? -1 : this.rows.indexOf(this.marked);
  }

  edit(value: string): void {
    this.value = value;
    this.marked = null;
    this.lost = false;
    this.open = !!value.trim();
    this.valueChange.emit(value);
  }

  pick(row: string): void {
    this.edit(row);
    this.close();
  }

  close(): void {
    this.open = false;
    this.marked = null;
    this.lost = false;
  }

  key(event: KeyboardEvent): void {
    if (event.isComposing) return;
    const rows = this.rows;
    if (event.key === 'Escape') {
      // A list on screen, or one still on its way, spends the key: the dialog round it stays.
      if (rows.length || (this.open && this.loading)) {
        event.preventDefault();
        event.stopPropagation();
      }
      this.close();
    } else if (event.key === 'Enter') {
      if (rows[this.active] !== undefined) {
        event.preventDefault();
        this.pick(rows[this.active]);
      } else {
        if (this.lost) event.preventDefault();
        this.close();
      }
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.open = true;
      this.lost = false;
      const shown = this.rows;
      const count = shown.length;
      if (!count) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const at = this.active;
      const next = at < 0 && step < 0 ? count - 1 : (at + step + count) % count;
      this.marked = shown[next];
      this.popup?.querySelectorAll('[role=option]')[next]?.scrollIntoView({ block: 'nearest' });
    }
  }

  ngOnDestroy(): void {
    document.removeEventListener('scroll', this.refit, true);
  }
}
