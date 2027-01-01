import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnDestroy,
  Output,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SearchClearComponent } from '../search-clear/search-clear.component';

/**
 * The one search box. Every list in the app grew its own icon-plus-input with its own
 * copy of the same CSS, so they drifted apart; this is the shared original the rest are
 * meant to be instances of.
 *
 * Extend it through the `trailing` slot rather than by restyling a local copy:
 *
 *   <app-search-input [(value)]="query" (debouncedChange)="reload()">
 *     <span trailing>{{ total }} matches</span>
 *   </app-search-input>
 */
@Component({
  selector: 'app-search-input',
  standalone: true,
  imports: [CommonModule, FormsModule, SearchClearComponent],
  template: `
    <div class="si-wrap" [class.si-wrap--compact]="compact">
      <i class="bi bi-search si-icon"></i>
      <!-- The clear button is placed against the input, not the row, so a trailing count
           beside the field is never drawn under it. -->
      <span class="si-field">
        <input
          #field
          class="si-input"
          type="text"
          [ngModel]="value"
          (ngModelChange)="onInput($event)"
          [placeholder]="placeholder"
          [title]="title"
          [attr.maxlength]="maxLength"
          [attr.aria-label]="ariaLabel"
          autocomplete="off"
          spellcheck="false"
          [attr.autofocus]="autofocus ? '' : null"
          [disabled]="disabled"
        />
        <app-search-clear
          class="si-clear"
          *ngIf="value && !disabled"
          [field]="field"
          (cleared)="clear()"
        ></app-search-clear>
      </span>
      <span class="si-trailing"><ng-content select="[trailing]"></ng-content></span>
    </div>
  `,
  styleUrls: ['./search-input.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SearchInputComponent implements OnDestroy {
  @Input() value = '';
  @Input() placeholder = 'Search…';
  @Input() title = '';
  @Input() ariaLabel: string | null = null;
  @Input() maxLength: number | null = null;
  /** The field a dialog starts in. */
  @Input() autofocus = false;
  @Input() disabled = false;

  /** Slightly shorter field, for dense panels. */
  @Input() compact = false;

  /** Set to 0 to emit on every keystroke. */
  @Input() debounceMs = 250;

  /** Fires immediately, for two-way binding. */
  @Output() valueChange = new EventEmitter<string>();

  /** Fires after the user stops typing — bind the actual query to this. */
  @Output() debouncedChange = new EventEmitter<string>();

  private timer: ReturnType<typeof setTimeout> | undefined;

  onInput(v: string): void {
    this.value = v;
    this.valueChange.emit(v);

    clearTimeout(this.timer);
    if (this.debounceMs <= 0) {
      this.debouncedChange.emit(v);
      return;
    }
    this.timer = setTimeout(() => this.debouncedChange.emit(v), this.debounceMs);
  }

  clear(): void {
    clearTimeout(this.timer);
    this.value = '';
    this.valueChange.emit('');
    this.debouncedChange.emit('');
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
  }
}
