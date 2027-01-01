import {
  SelectMenuComponent,
  SelectMenuOption,
} from '../../components/select-menu/select-menu.component';
import { SearchInputComponent } from '../../components/search-input/search-input.component';
import { TileArtComponent } from '../../components/tile-art/tile-art.component';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FilterChipsComponent } from '../../components/filter-chips/filter-chips.component';
import { COLOR_CHIPS } from '../../components/filter-chips/filter-chip-sets';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  catchError,
  map,
  of,
  Subject,
  startWith,
  switchMap,
  combineLatest,
  distinctUntilChanged,
  filter,
} from 'rxjs';
import { ExploreApiService, ExploreEntry } from '../../services/explore-api.service';
import { loadFailure, LoadFailure } from '../../utils/http-error.utils';
import { LoadErrorComponent } from '../../components/load-error/load-error.component';
import { CollectionFiltersComponent } from '../../components/collection-filters/collection-filters.component';
import { HostSheet } from '../../components/collection-filters/filter-tokens';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { directoryTokens } from '../explore-tokens';
import { keptAddress } from '../kept-address';
@Component({
  selector: 'app-commander-directory',
  standalone: true,
  imports: [
    SelectMenuComponent,
    SearchInputComponent,
    TileArtComponent,
    CommonModule,
    FilterChipsComponent,
    RouterModule,
    LoadErrorComponent,
    CollectionFiltersComponent,
  ],
  templateUrl: './commander-directory.component.html',
  styleUrls: ['../explore.component.fields.scss', './commander-directory.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommanderDirectoryComponent {
  private readonly api = inject(ExploreApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly reload = new Subject<number>();
  private attempts = 0;
  /** The sheet is giving its history entry back: the address in between is not a choice. */
  private returning = false;
  readonly state = signal<Partial<Record<string, string>>>({});
  readonly colors = COLOR_CHIPS.filter((chip) => chip.code !== 'M');
  // The API ignores C alongside a color. Keep the original URL (even invalid input)
  // until the reader changes the identity, then write only supported letters.
  readonly identity = computed(() => {
    const raw = this.state()['identity']?.toUpperCase() ?? '';
    const active = new Set(this.colors.filter((c) => raw.includes(c.code)).map((c) => c.code));
    if (active.size > 1) active.delete('C');
    return active;
  });

  toggleColor(code: string): void {
    const next = new Set(this.identity());
    if (!next.delete(code)) {
      if (code === 'C') next.clear();
      else next.delete('C');
      next.add(code);
    }
    this.change(
      'identity',
      this.colors
        .filter((c) => next.has(c.code))
        .map((c) => c.code)
        .join(''),
    );
  }

  readonly rows = signal<ExploreEntry[]>([]);
  readonly total = signal(0);
  readonly page = signal(1);
  readonly size = signal(40);
  readonly loading = signal(false);
  /** Why the directory did not load, else null. */
  readonly failed = signal<LoadFailure | null>(null);
  constructor() {
    combineLatest([this.route.queryParamMap, this.reload.pipe(startWith(0))])
      .pipe(
        filter(() => !this.returning),
        map(([q, attempt]) => {
          const p: Record<string, string> = {};
          for (const key of ['q', 'identity', 'mode', 'sort', 'dir', 'page', 'pageSize']) {
            const value = q.get('d_' + key);
            if (value != null) p[key] = value;
          }
          return { p, attempt };
        }),
        distinctUntilChanged(
          (a, b) => a.attempt === b.attempt && JSON.stringify(a.p) === JSON.stringify(b.p),
        ),
        switchMap(({ p }) => {
          this.state.set(p);
          this.loading.set(true);
          this.failed.set(null);
          return this.api.directoryPage(p).pipe(
            catchError((err) => {
              const failure = loadFailure(err, p['q']?.trim() ? 'query' : false);
              this.failed.set({
                ...failure,
                message: failure.message || 'Check the filters or try again.',
              });
              return of(null);
            }),
          );
        }),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe((result) => {
        this.loading.set(false);
        if (result) {
          this.rows.set(result.commanders);
          this.total.set(result.total);
          this.page.set(result.page);
          this.size.set(result.pageSize);
        } else this.rows.set([]);
      });
  }
  private readonly screen = inject(BreakpointsService);
  /** A phone, upright or on its side: search, Sort and Filters stand above the list. */
  readonly compact = computed(() => this.screen.isPhone() || this.screen.isShortLandscape());
  readonly sortOptions = computed((): SelectMenuOption[] =>
    [
      { value: 'decks', label: 'Deck count' },
      { value: 'rank', label: 'Scryfall EDHREC rank' },
      { value: 'name', label: 'Name' },
    ].map((option) => (this.compact() ? { ...option, buttonPrefix: 'Sort' } : option)),
  );
  readonly sheet = computed<HostSheet>(() => {
    const total = this.total();
    const count = this.loading() ? '…' : total.toLocaleString('en-US');
    return {
      key: 'directory',
      tokens: directoryTokens(
        this.state(),
        this.identity(),
        (key, value) => this.change(key, value),
        (code) => this.toggleColor(code),
      ),
      count: `${count} commander${total === 1 ? '' : 's'}`,
      clear: () => this.navigate({ d_q: null, d_identity: null, d_mode: null }),
      keepAddress: () => {
        const restore = keptAddress(this.router, this.route);
        this.returning = true;
        return () => {
          this.returning = false;
          restore();
        };
      },
    };
  });

  change(key: string, value: string): void {
    this.navigate({ ['d_' + key]: value || null }, key !== 'page');
  }
  private navigate(queryParams: Record<string, string | null>, firstPage = true): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        ...queryParams,
        ...(firstPage ? { d_page: null } : {}),
        // The server counts all time only (MtgEngine#892), so an old link loses its window.
        d_window: null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
      // The open filter sheet marks its history entry here; a replaced address keeps the mark.
      state: { ...history.state },
    });
  }
  retry(): void {
    this.reload.next(++this.attempts);
  }
}
