import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnDestroy,
  inject,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ActionsSubject } from '@ngrx/store';
import { Subject, takeUntil } from 'rxjs';
import { ImportDeckResult } from '../../services/deck-api.service';
import { ToastService } from '../../services/toast.service';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { sessionChanges } from '../../store/session-boundary';
import { pickedImportFile } from '../../utils/collection-import';
import { DeckFormatPickerComponent } from './deck-format-picker.component';
import { importReview } from './deck-import';
import { DeckListService } from './deck-list.service';

/**
 * The Decks page's Import window. It stays on the page while closed, so the draft, and a write
 * still under way, are there when it opens again.
 */
@Component({
  selector: 'app-deck-import-dialog',
  standalone: true,
  imports: [FormsModule, DialogFocusDirective, DeckFormatPickerComponent],
  templateUrl: './deck-import-dialog.component.html',
  styleUrls: ['./deck-import-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DeckImportDialogComponent implements OnDestroy {
  private readonly list = inject(DeckListService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroy$ = new Subject<void>();

  showImportModal = false;
  importFile: File | null = null;
  review: ReturnType<typeof importReview> | null = null;
  importName = '';
  importText = '';
  fileError = '';
  importFormat: string | null = null;
  importState: 'idle' | 'loading' | 'done' | 'error' = 'idle';
  importResult: ImportDeckResult | null = null;
  importError = '';

  constructor() {
    sessionChanges(inject(ActionsSubject))
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.closeImportModal();
        this.resetImport();
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Keep the draft and any outstanding write when the window closes. */
  openImportModal(): void {
    this.showImportModal = true;
    this.cdr.markForCheck();
  }

  private resetImport() {
    this.importName = '';
    this.importText = '';
    this.importFormat = null;
    this.importFile = null;
    this.fileError = '';
    this.importError = '';
    this.importState = 'idle';
    this.importResult = null;
    this.review = null;
  }

  closeImportModal(): void {
    this.showImportModal = false;
    if (this.importState === 'done') this.resetImport();
    this.cdr.markForCheck();
  }

  pickImport(files: FileList | null): void {
    if (this.importState === 'loading' || this.importFile) return;
    const { file, error } = pickedImportFile(files, true);
    if (!file) return;
    this.fileError = error;
    this.importError = '';
    this.importState = 'idle';
    if (!error) this.importFile = file;
    this.focusImport(error ? '.choose-file' : '.remove-file');
  }

  dropImport(event: DragEvent): void {
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    this.pickImport(event.dataTransfer.files);
  }

  removeImportFile(): void {
    this.importFile = null;
    this.fileError = '';
    this.importError = '';
    this.importState = 'idle';
    this.focusImport('textarea');
  }

  submitImport(): void {
    if (
      this.importState === 'loading' ||
      this.importState === 'done' ||
      (!this.importFile && !this.importText.trim())
    )
      return;
    const name = this.importName.trim();
    this.importState = 'loading';
    this.fileError = '';
    this.importError = '';
    this.cdr.markForCheck();
    this.list.importDeck(
      {
        ...(name ? { name } : {}),
        ...(this.importFile ? { file: this.importFile } : { text: this.importText }),
        ...(this.importFormat ? { format: this.importFormat } : {}),
      },
      (result) => {
        if (!this.showImportModal) {
          this.toast.show('Imported “' + result.deck.name + '”.', 'success');
          this.resetImport();
          return;
        }
        this.importState = 'done';
        this.importResult = result;
        if (!result.issues?.length) {
          this.goToImportedDeck();
          return;
        }
        this.review = importReview(result);
        this.focusImport('.submit-btn');
      },
      (message) => {
        this.importState = 'error';
        this.importError = message;
        if (this.showImportModal) this.focusImport('.submit-btn');
        else this.toast.error(message);
      },
    );
  }

  /** The control that had focus may be gone. Keep the page still and show the new message. */
  private focusImport(selector: string) {
    this.cdr.detectChanges();
    const dialog = this.host.nativeElement.querySelector<HTMLElement>('.import-modal')!;
    dialog.querySelector('.modal-body')!.scrollTop = 0;
    dialog.querySelector<HTMLElement>(selector)!.focus({ preventScroll: true });
  }

  goToImportedDeck(): void {
    if (this.importResult) {
      const id = this.importResult.deck.id;
      this.closeImportModal();
      this.router.navigate(['/deck', id]);
    }
  }
}
