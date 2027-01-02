import { SignInReturn } from '../../services/sign-in-return.service';
import { loadFailure, LoadFailure } from '../../utils/http-error.utils';
import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { LoadErrorComponent } from '../../components/load-error/load-error.component';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { SearchInputComponent } from '../../components/search-input/search-input.component';
import { UserAvatarComponent } from '../../components/user-avatar/user-avatar.component';
import { ProfileApiService } from '../../services/profile-api.service';
import { PlayerSummary } from '../../models/profile.models';
import { TabKeysDirective } from '../../shared/tab-keys.directive';

type SortKey = 'decks' | 'comments' | 'name';

/** The Sort choices, in the order the radio group draws them (MtgEngine#638). */
const SORT_OPTIONS: readonly { key: SortKey; label: string; title: string }[] = [
  { key: 'decks', label: 'Decks', title: 'Sort by most decks published' },
  { key: 'comments', label: 'Comments', title: 'Sort by most comments posted' },
  { key: 'name', label: 'A–Z', title: 'Sort alphabetically by username' },
];

@Component({
  selector: 'app-players-list',
  standalone: true,
  imports: [
    LoadErrorComponent,
    CommonModule,
    RouterModule,
    FormsModule,
    SearchInputComponent,
    UserAvatarComponent,
    TabKeysDirective,
  ],
  templateUrl: './players-list.component.html',
  styleUrls: ['./players-list.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlayersListComponent implements OnInit {
  players: PlayerSummary[] = [];
  loading = true;
  failed: LoadFailure | null = null;
  searchQuery = '';
  sortBy: SortKey = 'decks';
  readonly sortOptions = SORT_OPTIONS;

  /** Where the segmented control's thumb sits: the checked option's place in the row. */
  get sortIndex(): number {
    return SORT_OPTIONS.findIndex((o) => o.key === this.sortBy);
  }

  /** Memo for `filteredPlayers`, which a template binds and change detection re-runs constantly. */
  private memo: {
    players: PlayerSummary[];
    query: string;
    sort: SortKey;
    result: PlayerSummary[];
  } | null = null;

  constructor(
    private api: ProfileApiService,
    readonly cdr: ChangeDetectorRef,
    login?: SignInReturn,
  ) {
    const saved = login?.keep(this, () => ({ searchQuery: this.searchQuery, sortBy: this.sortBy }));
    if (saved) Object.assign(this, saved);
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading = true;
    this.cdr.markForCheck();
    this.api.getPlayers().subscribe({
      next: (players) => {
        this.players = players;
        this.failed = null;
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: (err) => {
        this.failed = loadFailure(err);
        this.loading = false;
        this.cdr.markForCheck();
      },
    });
  }

  /**
   * Filtered and sorted, memoized on the inputs that decide it.
   *
   * A template-bound getter runs on every change-detection pass; this one used to filter,
   * copy and sort the whole list each time, which is exactly what the repo's standard
   * calls out.
   */
  get filteredPlayers(): PlayerSummary[] {
    const query = this.searchQuery.trim().toLowerCase();

    if (
      this.memo &&
      this.memo.players === this.players &&
      this.memo.query === query &&
      this.memo.sort === this.sortBy
    ) {
      return this.memo.result;
    }

    // Display name and tagline are searchable too: someone who set a display name is far
    // more findable by it than by the handle they registered with.
    const matches = query
      ? this.players.filter((p) =>
          [p.username, p.displayName, p.tagline].some((field) =>
            field?.toLowerCase().includes(query),
          ),
        )
      : [...this.players];

    if (this.sortBy === 'decks') matches.sort((a, b) => b.deckCount - a.deckCount);
    else if (this.sortBy === 'comments') matches.sort((a, b) => b.commentCount - a.commentCount);
    else matches.sort((a, b) => a.username.localeCompare(b.username));

    this.memo = { players: this.players, query, sort: this.sortBy, result: matches };
    return matches;
  }

  setSortBy(sort: SortKey): void {
    this.sortBy = sort;
    this.cdr.markForCheck();
  }

  formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  }
}
