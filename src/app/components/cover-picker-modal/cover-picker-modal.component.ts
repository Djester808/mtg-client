import { TileArtComponent } from '../tile-art/tile-art.component';
import { coverArt } from '../../utils/cover-art';
import { afterSearchPause, LoadFailure, loadFailure } from '../../utils/http-error.utils';
import {
  Component,
  Input,
  Output,
  EventEmitter,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  OnDestroy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { SearchInputComponent } from '../search-input/search-input.component';
import { EMPTY, of, Subject } from 'rxjs';
import { debounceTime, switchMap, catchError, takeUntil } from 'rxjs/operators';
import { CardDto } from '../../models/card.models';
import { CardApiService } from '../../services/card-api.service';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { LoadErrorComponent } from '../load-error/load-error.component';
import { TabKeysDirective } from '../../shared/tab-keys.directive';

@Component({
  selector: 'app-cover-picker-modal',
  standalone: true,
  imports: [
    TileArtComponent,
    CommonModule,
    SearchInputComponent,
    DialogFocusDirective,
    TabKeysDirective,
    LoadErrorComponent,
  ],
  templateUrl: './cover-picker-modal.component.html',
  styleUrls: ['./cover-picker-modal.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CoverPickerModalComponent implements OnDestroy {
  @Input() currentCoverUri: string | null = null;
  @Input() allowRemoval = false;
  @Input() coverHint = '';
  @Output() coverSelected = new EventEmitter<string | null>();
  @Output() closed = new EventEmitter<void>();

  searchText = '';
  results: CardDto[] = [];
  loading = false;
  searched = false;
  searchFailed: LoadFailure | null = null;
  /**
   * The result checked in the radio group (MtgEngine#648): the current cover when a search
   * finds it, then whatever the reader picks; -1 while none is. A radio checks as focus moves,
   * so picking only checks: Set cover is what writes it. An emptied search leaves the index
   * as it was: with no results it names no card, and the next results set it afresh.
   */
  // mutation-gate equivalent `+1`: before the first search there are no results, so index 1 names no card either.
  checked = -1;

  private search$ = new Subject<string>();
  private destroy$ = new Subject<void>();

  constructor(
    private api: CardApiService,
    private cdr: ChangeDetectorRef,
  ) {
    this.search$
      .pipe(
        debounceTime(350),
        switchMap((q) => {
          if (!q.trim()) {
            this.searchFailed = null;
            this.loading = false;
            this.searched = false;
            this.results = [];
            this.cdr.markForCheck();
            return EMPTY;
          }
          this.loading = true;
          this.searched = true;
          this.cdr.markForCheck();
          return this.api.searchCards(`name:"${q.trim()}"`, 40).pipe(
            afterSearchPause(),
            takeUntil(this.search$),
            catchError((err) => {
              this.searchFailed = loadFailure(err, 'search');
              return of(null);
            }),
          );
        }),
        takeUntil(this.destroy$),
      )
      .subscribe((res) => {
        if (res) this.searchFailed = null;
        this.results = res ?? [];
        // A new search starts the choice again, from the current cover if it is here.
        this.checked = this.results.findIndex((card) => this.isSelected(card));
        this.loading = false;
        this.cdr.markForCheck();
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  onInput(): void {
    if (this.searchFailed?.kind === 'refused') {
      this.searchFailed = null;
      this.searched = false;
    }
    this.search$.next(this.searchText);
  }

  retry(): void {
    this.loading = true;
    this.cdr.markForCheck();
    this.onInput();
  }

  cardImageUri(card: CardDto): string | null {
    return coverArt(card.imageUriArtCrop ?? card.imageUriNormal ?? card.imageUriSmall);
  }

  /**
   * The card is the cover the deck or binder has now. With no cover there is nothing to match:
   * a card with no art crop would otherwise match `null` and open checked.
   */
  isSelected(card: CardDto): boolean {
    const cover = coverArt(this.currentCoverUri);
    return (
      cover !== null &&
      (cover === this.cardImageUri(card) || cover === coverArt(card.imageUriNormal))
    );
  }

  /** The result Tab reaches: the checked one, or the first while none is. */
  get tabStop(): number {
    return Math.max(this.checked, 0);
  }

  choose(index: number): void {
    this.checked = index;
  }

  /**
   * Enter on a card sets it as the cover at once, as Enter on a native radio submits its form
   * (#234 review): the keyboard path is the arrows then Enter, not a Tab past Cancel. The
   * keydown's default would click the card, which only checks it; that is not wanted here.
   */
  commit(index: number, event: Event): void {
    event.preventDefault();
    this.checked = index;
    this.confirm();
  }

  /** Set cover: write the same artwork the reader previewed. */
  confirm(): void {
    const card = this.results[this.checked];
    if (!card) return;
    this.coverSelected.emit(this.cardImageUri(card));
  }

  close(): void {
    this.closed.emit();
  }

  overlayClick(event: MouseEvent): void {
    if ((event.target as HTMLElement).classList.contains('cp-overlay')) this.closed.emit();
  }
}
