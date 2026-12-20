import { CommonModule } from '@angular/common';
import { HttpResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  Output,
  inject,
  signal,
} from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { copyText, downloadFile } from '../../utils/file-transfer';
import { describeHttpError } from '../../utils/http-error.utils';

/** One row of an export dialog: a file format the server writes. */
export interface ExportOption<F extends string = string> {
  format: F;
  label: string;
  description: string;
  /** A list someone pastes into another app; the file-only formats have no Copy. */
  copyable: boolean;
  /** Used when the server's Content-Disposition names no file. */
  fallbackFile: string;
  /** What this format changes or leaves out of this export, counted from it: shown with a warning icon. */
  warnings?: readonly string[];
  /** What this format always leaves out, shown under its description. */
  notes?: readonly string[];
}

let nextId = 0;

/**
 * Exports something (a deck, a collection) in each of its formats, by copy or download. The
 * server writes every format; this only fetches the file through `fetch` and hands it over,
 * saved under the name the server's Content-Disposition gives.
 *
 * Escape, the close button and a tap on the backdrop close it; focus returns to the trigger.
 */
@Component({
  selector: 'app-export-dialog',
  standalone: true,
  imports: [CommonModule, DialogFocusDirective],
  templateUrl: './export-dialog.component.html',
  styleUrls: ['./export-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  hostDirectives: [ToBodyDirective],
})
export class ExportDialogComponent {
  @Input({ required: true }) heading = '';
  @Input({ required: true }) lead = '';
  @Input({ required: true }) options: readonly ExportOption[] = [];
  /** The file in one format; its response's Content-Disposition names it. */
  @Input({ required: true }) fetch!: (format: string) => Observable<HttpResponse<Blob>>;
  /** One line under the lead, announced politely when it changes (what the formats' notes add up to). */
  @Input() notice = '';
  @Output() closed = new EventEmitter<void>();

  readonly headingId = `export-heading-${++nextId}`;
  readonly leadId = `export-lead-${nextId}`;
  /** The request in flight, as "<format>:<copy|download>"; one at a time. */
  readonly pending = signal<string | null>(null);
  readonly status = signal('');
  readonly failed = signal(false);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly cdr = inject(ChangeDetectorRef);

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closed.emit();
  }

  trackFormat(_: number, option: ExportOption): string {
    return option.format;
  }

  async copy(option: ExportOption): Promise<void> {
    if (!this.start(option, 'copy')) return;
    try {
      const text = firstValueFrom(this.fetch(option.format)).then(
        (response) => response.body?.text() ?? '',
      );
      await copyText(text);
      this.finish(`${option.label} list copied.`, false);
    } catch (error) {
      this.finish(describeHttpError(error, 'Copy failed. Use Download instead.'), true);
    }
  }

  async download(option: ExportOption): Promise<void> {
    if (!this.start(option, 'download')) return;
    try {
      const name = await downloadFile(this.fetch(option.format), option.fallbackFile);
      this.finish(`${name} downloaded.`, false);
    } catch (error) {
      this.finish(describeHttpError(error, 'Download failed. Please try again.'), true);
    }
  }

  /** The id of a row's notes, so its buttons are described by what the format loses. */
  notesId(option: ExportOption): string | null {
    return option.warnings?.length || option.notes?.length
      ? `${this.headingId}-${option.format}-notes`
      : null;
  }

  isPending(option: ExportOption, action: 'copy' | 'download'): boolean {
    return this.pending() === `${option.format}:${action}`;
  }

  private start(option: ExportOption, action: 'copy' | 'download'): boolean {
    if (this.pending()) return false;
    this.pending.set(`${option.format}:${action}`);
    this.status.set('');
    this.failed.set(false);
    return true;
  }

  private finish(message: string, failed: boolean): void {
    this.pending.set(null);
    this.status.set(message);
    this.failed.set(failed);
    this.keepInView();
  }

  /**
   * The result line draws nothing until it has text (MtgEngine#419), so when it appears it takes
   * its height from the scrolling list. Draw it now, then scroll the pressed button back into
   * view if that pushed it off the foot of the list. Focus outside the dialog is left alone.
   */
  private keepInView(): void {
    this.cdr.detectChanges();
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && this.host.contains(focused))
      focused.scrollIntoView({ block: 'nearest' });
  }
}
