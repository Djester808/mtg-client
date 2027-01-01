import { SignInReturn } from '../services/sign-in-return.service';
import { TileArtComponent } from '../components/tile-art/tile-art.component';
import { loadFailure, SIGN_IN_SEARCH } from '../utils/http-error.utils';
import { CardOpenDirective } from '../shared/card-open.directive';
import {
  Component,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  OnInit,
  OnDestroy,
  HostListener,
  ElementRef,
} from '@angular/core';
import { LoadErrorComponent } from '../components/load-error/load-error.component';
import { LoadMoreDirective } from '../components/load-error/load-more.directive';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormsModule } from '@angular/forms';
import { Subject, combineLatest } from 'rxjs';
import {
  debounceTime,
  distinctUntilChanged,
  switchMap,
  startWith,
  map,
  takeUntil,
  of,
  combineLatestWith,
} from 'rxjs';
import { TabKeysDirective } from '../shared/tab-keys.directive';
import { CardDto, PrintingDto } from '../models/card.models';
import { CardApiService } from '../services/card-api.service';
import { PrintingsService } from '../services/printings.service';
import { ManaCostComponent } from '../components/mana-cost/mana-cost.component';
import { shownPrintingId } from '../components/card-modal/card-modal-price.pipe';
import { CardModalComponent } from '../components/card-modal/card-modal.component';
import { CardSearchBase } from '../components/card-search-base';
import { FilterFacetsComponent } from '../components/filter-facets/filter-facets.component';
import { COLOR_CHIPS, RARITY_CHIPS } from '../components/filter-chips/filter-chip-sets';
import { SearchClearComponent } from '../components/search-clear/search-clear.component';
import { SearchTogglesComponent } from '../components/search-toggles/search-toggles.component';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [
    TileArtComponent,
    CardOpenDirective,
    LoadErrorComponent,
    LoadMoreDirective,
    CommonModule,
    ReactiveFormsModule,
    FormsModule,
    ManaCostComponent,
    CardModalComponent,
    FilterFacetsComponent,
    SearchClearComponent,
    SearchTogglesComponent,
    TabKeysDirective,
  ],
  templateUrl: './home.component.html',
  styleUrls: ['./home.component.scss'],
  // OnPush is safe here: every mutation path already calls cdr.markForCheck().
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeComponent extends CardSearchBase implements OnInit, OnDestroy {
  // Filter/query/paging state and toggles live in CardSearchBase.

  readonly signInSearch = SIGN_IN_SEARCH;
  readonly PAGE_SIZE = 60;
  searchFailed: { message: string } | null = null;

  // ---- Card detail modal -------------------------------------

  selectedCard: CardDto | null = null;
  modalPrintings: PrintingDto[] = [];
  modalViewScryfallId: string | null = null;
  modalFlipped = false;

  // ---- Filter options ----------------------------------------

  readonly colorOptions = COLOR_CHIPS;

  readonly rarityOptions = RARITY_CHIPS;

  // ---- Internals ---------------------------------------------

  private destroy$ = new Subject<void>();

  constructor(
    private api: CardApiService,
    private printings: PrintingsService,
    private cdr: ChangeDetectorRef,
    private elRef: ElementRef,
    login: SignInReturn,
  ) {
    super();
    const saved = login.keep(this, () => ({
      text: this.searchText.value,
      filters: this.filters,
      matchCase: this.matchCase,
      matchWord: this.matchWord,
      useRegex: this.useRegex,
      setQuery: this.setQuery,
      setDropOpen: this.setDropOpen,
    }));
    if (saved) {
      Object.assign(this.filters, saved.filters);
      this.matchCase = saved.matchCase;
      this.matchWord = saved.matchWord;
      this.useRegex = saved.useRegex;
      this.setQuery = saved.setQuery;
      this.setDropOpen = saved.setDropOpen;
      this.searchText.setValue(saved.text);
    }
  }

  @HostListener('document:click', ['$event'])
  onDocClick(e: MouseEvent): void {
    // The wrapper itself counts as outside: at large text on a phone it is the backdrop.
    const wrap = this.elRef.nativeElement.querySelector('.set-dropdown-wrap');
    if (this.setDropOpen && (e.target === wrap || !wrap?.contains(e.target)))
      this.setDropOpen = false;
  }

  ngOnInit(): void {
    // Reload set list whenever non-set filters change
    combineLatest([
      this.searchText.valueChanges.pipe(startWith(this.searchText.value)),
      this.filterChange$,
    ])
      .pipe(
        debounceTime(350),
        map(([text]) => this.buildNonSetQuery(text ?? '')),
        distinctUntilChanged(),
        combineLatestWith(this.retrySets$),
        switchMap(([q]) =>
          this.readSets(this.api.getSets(q || undefined), () => this.cdr.markForCheck()),
        ),
        takeUntil(this.destroy$),
      )
      .subscribe((sets) => {
        this.allSets = sets;
        this.cdr.markForCheck();
      });

    combineLatest([
      this.searchText.valueChanges.pipe(startWith(this.searchText.value)),
      this.filterChange$,
    ])
      .pipe(
        debounceTime(350),
        map(([text]) => ({
          query: this.buildQuery(text ?? ''),
          sortBy: this.sortBy,
          sortDir: this.sortDir,
          matchCase: this.matchCase,
          matchWord: this.matchWord,
          useRegex: this.useRegex,
        })),
        distinctUntilChanged(
          (a, b) =>
            !this.askAgain &&
            a.query === b.query &&
            a.sortBy === b.sortBy &&
            a.sortDir === b.sortDir &&
            a.matchCase === b.matchCase &&
            a.matchWord === b.matchWord &&
            a.useRegex === b.useRegex,
        ),
        combineLatestWith(this.retrySearch$),
        switchMap(([{ query, sortBy, sortDir, matchCase, matchWord, useRegex }]) => {
          this.resetPageRequests();
          if (!query.trim()) {
            this.searchFailed = null;
            this.loading = false;
            this.searched = false;
            this.results = [];
            this.hasMore = false;
            this.cdr.markForCheck();
            return of(null);
          }
          this.loading = true;
          this.searched = true;
          this.cdr.markForCheck();
          this.fetchPage = (offset) =>
            this.api.searchCards(
              query,
              this.PAGE_SIZE,
              offset,
              sortBy,
              sortDir,
              matchCase,
              matchWord,
              useRegex,
            );
          return this.firstPage(this.fetchPage(0), (err) => {
            this.searchFailed = err === null ? null : loadFailure(err, 'search');
            this.cdr.markForCheck();
          });
        }),
        takeUntil(this.destroy$),
      )
      .subscribe((res) => {
        if (res !== null) {
          this.results = res;
          this.hasMore = res.length === this.PAGE_SIZE;
          this.loading = false;
          this.flippedIds.clear();
        }
        this.cdr.markForCheck();
      });

    this.nextPages(this.PAGE_SIZE, () => this.cdr.markForCheck())
      .pipe(takeUntil(this.destroy$))
      .subscribe();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  toggleFlip(card: CardDto, event: MouseEvent): void {
    event.stopPropagation();
    if (this.flippedIds.has(card.cardId)) this.flippedIds.delete(card.cardId);
    else this.flippedIds.add(card.cardId);
    this.cdr.markForCheck();
  }

  cardImage(card: CardDto): string | null {
    if (this.flippedIds.has(card.cardId) && card.imageUriNormalBack) return card.imageUriNormalBack;
    return card.imageUriNormal;
  }

  /** "Load More" appends to `results`; without trackBy every append rebuilt the whole grid. */
  trackByCardId(_: number, card: CardDto): string {
    return card.cardId;
  }

  // ---- Card detail -------------------------------------------

  openCard(card: CardDto): void {
    this.selectedCard = card;
    this.modalFlipped = false;
    const cached = this.printings.cached(card.oracleId);
    this.modalPrintings = cached ?? [];
    this.modalViewScryfallId = shownPrintingId(this.modalPrintings, card);
    if (!cached) {
      this.printings
        .get(card.oracleId)
        .pipe(takeUntil(this.destroy$))
        .subscribe((printings) => {
          if (this.selectedCard === card) {
            this.modalPrintings = printings;
            this.modalViewScryfallId = shownPrintingId(printings, card, this.modalViewScryfallId);
          }
          this.cdr.markForCheck();
        });
    }
    this.cdr.markForCheck();
  }

  closeCard(): void {
    this.selectedCard = null;
    this.cdr.markForCheck();
  }

  // ---- Query builder -----------------------------------------

  private buildQuery(text: string): string {
    const base = this.buildNonSetQuery(text);
    const setToken = this.activeSet ? `s:${this.activeSet}` : '';
    return [base, setToken].filter(Boolean).join(' ');
  }
}
