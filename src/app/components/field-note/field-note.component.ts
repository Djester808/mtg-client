import { ChangeDetectionStrategy, Component, HostBinding, Input } from '@angular/core';

/**
 * What stands under a field (MtgEngine#1200): its hint, or what is wrong in the same place.
 * With neither it takes no room: no empty row is kept for a message that may come. The field
 * names this element in `aria-describedby`. The alert box stays in the page, so a screen
 * reader hears the sentence as it arrives; the hint is outside it.
 */
@Component({
  selector: 'app-field-note',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div role="alert">
      @if (error) {
        <p class="field-error auth-error">
          <i class="bi bi-exclamation-circle" aria-hidden="true"></i><span>{{ error }}</span>
        </p>
      }
    </div>
    @if (!error && hint) {
      <p class="field-hint" [attr.aria-live]="live ? 'polite' : null">{{ hint }}</p>
    }`,
  styles: `
    :host {
      display: block;
    }
    /* Out of the column, so that it adds no gap while there is nothing to say. */
    :host(.is-empty) {
      position: absolute;
    }
    p {
      line-height: 1.5;
    }
    .field-hint {
      color: var(--text-dim);
    }
  `,
})
export class FieldNoteComponent {
  @Input() error: string | null = null;
  @Input() hint = '';
  /** A hint that changes as the reader types is read out. */
  @Input() live = false;

  @HostBinding('class.is-empty')
  get empty(): boolean {
    return !this.error && !this.hint;
  }
}
