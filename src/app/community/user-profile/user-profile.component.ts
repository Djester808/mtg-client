import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnInit,
  OnDestroy,
  inject,
} from '@angular/core';
import { SignInOffer } from '../../services/sign-in-offer.service';
import { CommonModule } from '@angular/common';
import { RouterModule, ActivatedRoute } from '@angular/router';
import { OracleSymbolsPipe } from '../../pipes/oracle-symbols.pipe';
import { UserAvatarComponent } from '../../components/user-avatar/user-avatar.component';
import { TileArtComponent } from '../../components/tile-art/tile-art.component';
import { ProfileApiService } from '../../services/profile-api.service';
import { UserComment, UserProfile } from '../../models/profile.models';
import { timeAgo as relativeTime } from '../../utils/time';
import { describeHttpError, loadFailure, LoadFailure } from '../../utils/http-error.utils';

import {
  BehaviorSubject,
  Subject,
  Subscription,
  catchError,
  combineLatest,
  map,
  of,
  switchMap,
  takeUntil,
} from 'rxjs';
import { LoadErrorComponent } from '../../components/load-error/load-error.component';
import { LoadMoreDirective } from '../../components/load-error/load-more.directive';
import { Store } from '@ngrx/store';
import { selectUsername } from '../../store/auth/auth.selectors';
import { SafetyApiService } from '../../services/safety-api.service';
import { ContentMenuComponent } from '../../components/content-menu/content-menu.component';
import { TabKeysDirective } from '../../shared/tab-keys.directive';

type Tab = 'decks' | 'comments';

/** Usernames are unique without regard to case on the server. */
function sameName(a: string, b: string): boolean {
  return a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;
}

/** Matches the server's embedded first page, so "load more" starts cleanly at page 2. */
const COMMENT_PAGE_SIZE = 10;

/**
 * Someone's public profile: what they wrote about themselves, and what their decks,
 * collections and comments say about them.
 *
 * Everything here is public by construction — the payload this binds to has no private
 * field to leak. Collection *value* is on the owner-only endpoint and is rendered by the
 * account page instead.
 */
@Component({
  selector: 'app-user-profile',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    OracleSymbolsPipe,
    UserAvatarComponent,
    TileArtComponent,
    ContentMenuComponent,
    TabKeysDirective,
    LoadErrorComponent,
    LoadMoreDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './user-profile.component.html',
  styleUrls: ['./user-profile.component.scss'],
})
export class UserProfileComponent implements OnInit, OnDestroy {
  private readonly destroy$ = new Subject<void>();
  private commentsRequest?: Subscription;
  profile: UserProfile | null = null;
  loading = true;
  error: string | null = null;
  /** The kind of the failed read `error` words. */
  failure: LoadFailure | null = null;
  /** Only a real 404 says the player does not exist; anything else can be tried again. */
  missing = false;
  private readonly again = new BehaviorSubject<void>(undefined);
  private asked = '';
  activeTab: Tab = 'decks';

  /** Grows as pages are pulled in; seeded from the profile payload's embedded first page. */
  comments: UserComment[] = [];
  commentsTotal = 0;
  commentsLoading = false;
  /** Why "Load more" did not load, until a page arrives. */
  commentsFailed: LoadFailure | null = null;
  private commentPage = 1;

  /** The signed-in member's username, or null when signed out. */
  viewer: string | null = null;
  /** Whether the viewer blocks this player (MtgEngine#139). */
  blocked = false;

  constructor(
    private route: ActivatedRoute,
    private api: ProfileApiService,
    private cdr: ChangeDetectorRef,
    private store: Store,
    private safety: SafetyApiService,
  ) {}

  /** A block an ended session refused: its Sign in stands under the name. */
  readonly offer = inject(SignInOffer);

  ngOnInit(): void {
    this.store
      .select(selectUsername)
      .pipe(takeUntil(this.destroy$))
      .subscribe((viewer) => {
        this.viewer = viewer;
        this.cdr.markForCheck();
      });
    combineLatest([this.route.paramMap, this.again])
      .pipe(
        switchMap(([params]) => {
          // A retry keeps the panel, busy, so focus stays on its button.
          const username = params.get('username') ?? '';
          const retrying = username === this.asked && this.error !== null;
          this.asked = username;
          this.commentsRequest?.unsubscribe();
          this.offer.clear();
          this.profile = null;
          this.comments = [];
          this.commentsTotal = 0;
          this.commentsLoading = false;
          this.commentsFailed = null;
          this.commentPage = 1;
          this.activeTab = 'decks';
          this.loading = true;
          if (!retrying) this.error = null;
          this.cdr.markForCheck();
          return this.api.getProfile(username).pipe(
            map((profile) => {
              this.error = null;
              return profile;
            }),
            catchError((err) => {
              this.missing = err?.status === 404;
              this.failure = loadFailure(err);
              this.error = this.missing
                ? describeHttpError(err, 'That profile could not be loaded.')
                : this.failure.message;
              return of(null);
            }),
          );
        }),
        takeUntil(this.destroy$),
      )
      .subscribe((profile) => {
        this.profile = profile;
        this.comments = profile?.recentComments ?? [];
        this.commentsTotal = profile?.commentCount ?? 0;
        this.loading = false;
        this.blocked = false;
        this.cdr.markForCheck();
        if (profile && this.canModerate) this.loadBlockState(profile.username);
      });
  }

  retry(): void {
    this.again.next();
  }

  /** A signed-in member looking at someone else's profile gets the report / block menu. */
  get canModerate(): boolean {
    return !!this.viewer && !!this.profile && !sameName(this.viewer, this.profile.username);
  }

  private loadBlockState(username: string): void {
    this.safety
      .blocks()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (blocks) => {
          this.blocked = blocks.some((b) => sameName(b.username, username));
          this.cdr.markForCheck();
        },
        // Without the list the menu still offers Block; blocking twice is harmless.
        error: () => undefined,
      });
  }

  blockChanged(blocked: boolean): void {
    this.blocked = blocked;
    this.cdr.markForCheck();
  }

  ngOnDestroy(): void {
    this.offer.clear();
    this.commentsRequest?.unsubscribe();
    this.destroy$.next();
    this.destroy$.complete();
  }

  get name(): string {
    return this.profile?.displayName?.trim() || this.profile?.username || '';
  }

  /** True while there is more history than has been fetched. */
  get hasMoreComments(): boolean {
    return this.comments.length < this.commentsTotal;
  }

  setTab(tab: Tab): void {
    this.activeTab = tab;
    this.cdr.markForCheck();
  }

  loadMoreComments(): void {
    if (!this.profile || this.commentsLoading || !this.hasMoreComments) return;

    this.commentsLoading = true;
    this.cdr.markForCheck();

    this.commentsRequest = this.api
      .getComments(this.profile.username, this.commentPage + 1, COMMENT_PAGE_SIZE)
      .subscribe({
        next: (page) => {
          // Deduped by id rather than trusting the page boundary: the embedded first page
          // is the server's choice of size, and if it ever stops matching COMMENT_PAGE_SIZE
          // the overlap would otherwise render the same comment twice.
          const seen = new Set(this.comments.map((c) => c.commentId));
          this.comments = [...this.comments, ...page.items.filter((c) => !seen.has(c.commentId))];
          this.commentsTotal = page.total;
          this.commentPage = page.page;
          this.commentsFailed = null;
          this.commentsLoading = false;
          this.cdr.markForCheck();
        },
        error: (err) => {
          this.commentsFailed = loadFailure(err);
          this.commentsLoading = false;
          this.cdr.markForCheck();
        },
      });
  }

  /** Delegates to the shared helper; see `utils/time.ts`. */
  timeAgo(iso: string): string {
    return relativeTime(iso);
  }

  formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }

  manaClass(color: string): string {
    return `ms-${color.toLowerCase()}`;
  }

  /** Share of the colour bar this colour takes, as a percentage. */
  colorShare(deckCount: number): number {
    const total = this.profile?.stats.colorSpread.reduce((sum, c) => sum + c.deckCount, 0) ?? 0;
    return total === 0 ? 0 : Math.round((deckCount / total) * 100);
  }
}
