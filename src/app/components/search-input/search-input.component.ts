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
  imports: [CommonModule, FormsModule],
  template: `
    <div class="si-wrap" [class.si-wrap--compact]="compact">
      <i class="bi bi-search si-icon"></i>
      <input
        class="si-input"
        type="text"
        [ngModel]="value"
        (ngModelChange)="onInput($event)"
        [placeholder]="placeholder"
        [title]="title"
        autocomplete="off"
        spellcheck="false"
      />
      <button
        class="si-clear"
        *ngIf="value"
        (click)="clear()"
        type="button"
        title="Clear search"
        aria-label="Clear search"
      >
        <i class="bi bi-x-circle"></i>
      </button>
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
