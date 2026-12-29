import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Input,
  OnChanges,
  SimpleChanges,
  inject,
} from '@angular/core';

/** What a window or rename field says about its save: that it is on its way, or why it failed. */
@Component({
  selector: 'app-save-status',
  standalone: true,
  template: `
    <p role="status" [class.sr-only]="!busyText">{{ busyText }}</p>
    @if (error) {
      <p role="alert" class="save-error" [id]="errorId">
        <i class="bi bi-exclamation-circle" aria-hidden="true"></i>
        <span>{{ error }}</span>
      </p>
    }
  `,
  styleUrls: ['./save-status.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SaveStatusComponent implements OnChanges {
  @Input() error = '';
  @Input() busyText = '';
  @Input() errorId: string | null = null;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** A short window at large text scrolls, and the reason must not arrive out of sight. */
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['error'] && this.error)
      setTimeout(() => this.host.nativeElement.scrollIntoView({ block: 'nearest' }));
  }
}
