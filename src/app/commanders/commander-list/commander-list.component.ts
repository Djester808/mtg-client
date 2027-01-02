import { SignInReturn } from '../../services/sign-in-return.service';
import { TileArtComponent } from '../../components/tile-art/tile-art.component';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnInit,
  OnDestroy,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { CommandersApiService } from '../../services/commanders-api.service';
import { CommanderSummary } from '../../models/commander.models';
import { ManaCostPipe } from '../../pipes/mana-cost.pipe';
import { SearchInputComponent } from '../../components/search-input/search-input.component';
import { matchesColorSelection } from '../../utils/color-filter';
import { COLOR_CHIPS } from '../../components/filter-chips/filter-chip-sets';
import { TabKeysDirective } from '../../shared/tab-keys.directive';
import { loadFailure, LoadFailure } from '../../utils/http-error.utils';
import { LoadErrorComponent } from '../../components/load-error/load-error.component';

@Component({
  selector: 'app-commander-list',
  standalone: true,
  imports: [
    TileArtComponent,
    CommonModule,
    RouterModule,
    FormsModule,
    ManaCostPipe,
    SearchInputComponent,
    TabKeysDirective,
    LoadErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './commander-list.component.html',
  styleUrls: ['./commander-list.component.scss'],
})
export class CommanderListComponent implements OnInit, OnDestroy {
  private request?: Subscription;
  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }
  commanders: CommanderSummary[] = [];
  loading = true;
  error: LoadFailure | null = null;
  /** A list has arrived: from then on a reload keeps the filter bar up. */
  private answered = false;

  searchQuery = '';
  selectedColors = new Set<string>();
  dateIndex = 0;
  get dateMonths(): number {
    return this.datePresets[this.dateIndex].months;
  }

  /** Phone-only disclosure for the colour and period rows; desktop never collapses. */
  filtersOpen = false;

  /** The shared colour vocabulary. Multicolor is not an identity a commander filters by. */
  readonly colorOptions = COLOR_CHIPS.filter((c) => c.code !== 'M');
  readonly datePresets: { label: string; months: number }[] = [
    { label: 'All', months: 0 },
    { label: '3M', months: 3 },
    { label: '6M', months: 6 },
    { label: '1Y', months: 12 },
    { label: '2Y', months: 24 },
  ];

  constructor(
    private api: CommandersApiService,
    readonly cdr: ChangeDetectorRef,
    login?: SignInReturn,
  ) {
    const saved = login?.keep(this, () => ({
      searchQuery: this.searchQuery,
      selectedColors: this.selectedColors,
      dateIndex: this.dateIndex,
      filtersOpen: this.filtersOpen,
    }));
    if (saved) Object.assign(this, saved);
  }

  ngOnInit(): void {
    this.loadCommanders();
  }

  loadCommanders(retrying = false): void {
    this.request?.unsubscribe();
    this.loading = true;
    // A retry keeps the panel, busy, so focus stays on its button.
    if (!retrying) this.error = null;
    this.cdr.markForCheck();

    const q = this.searchQuery.trim();

    // With no query, show the community ranking. With one, search the whole card
    // corpus: the ranked list only holds commanders that already have a deck here,
    // so filtering it locally could never find most commanders.
    const source$ = q
      ? this.api.searchCommanders(q, 200)
      : this.api.getTopCommanders(200, this.dateMonths);

    this.request = source$.subscribe({
      next: (data) => {
        this.commanders = data;
        this.error = null;
        this.loading = false;
        this.answered = true;
        this.cdr.markForCheck();
      },
      error: (err) => {
        this.error = loadFailure(err, q ? 'query' : false);
        this.loading = false;
        this.cdr.markForCheck();
      },
    });
  }

  /** Debouncing lives in the shared search box. */
  onSearchChanged(q: string): void {
    this.searchQuery = q;
    this.loadCommanders();
  }

  setDatePreset(index: number): void {
    if (this.dateIndex === index) return;
    this.dateIndex = index;
    this.loadCommanders();
  }

  get filteredCommanders(): CommanderSummary[] {
    // Name matching is done server-side now; only colour filtering stays local.
    // The rule is shared — this screen used to require the identity to contain *all* the
    // selected colours, so Red+White listed only Boros-or-wider commanders and never a
    // mono-red one, disagreeing with every other pip row in the app.
    return this.commanders.filter((cmd) =>
      matchesColorSelection(cmd.colorIdentity, this.selectedColors),
    );
  }

  get hasActiveFilters(): boolean {
    return !!this.searchQuery.trim() || this.selectedColors.size > 0 || this.dateMonths > 0;
  }

  /**
   * The filter bar shows while there is a list or a filter to change, and through every reload
   * after the first answer. Tearing it down for a reload dropped focus from the control just
   * used: the period chosen (MtgEngine#588), the search field (#630, #643), and the field again
   * when clearing a query that matched nothing. Before the first answer, and under an empty
   * list with no filter on, there is nothing to filter, so there is no bar.
   */
  get showFilters(): boolean {
    return this.commanders.length > 0 || this.hasActiveFilters || (this.loading && this.answered);
  }

  /**
   * The pill's dot: a filter is narrowing the list from behind the closed panel. The search
   * field is not counted — it stays on screen beside the pill and shows its own text.
   */
  get hasCollapsedFilters(): boolean {
    return this.selectedColors.size > 0 || this.dateMonths > 0;
  }

  toggleFilters(): void {
    this.filtersOpen = !this.filtersOpen;
    this.cdr.markForCheck();
  }

  toggleColor(c: string): void {
    this.selectedColors.has(c) ? this.selectedColors.delete(c) : this.selectedColors.add(c);
    this.cdr.markForCheck();
  }

  clearFilters(): void {
    const hadQuery = !!this.searchQuery.trim();
    this.searchQuery = '';
    this.selectedColors.clear();
    // Clearing a search must reload: the results on screen came from the search
    // endpoint, not the ranked list, so dropping the query alone would leave them up.
    if (this.dateMonths !== 0 || hadQuery) {
      this.dateIndex = 0;
      this.loadCommanders();
    } else {
      this.cdr.markForCheck();
    }
  }
}
