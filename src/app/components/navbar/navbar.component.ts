import {
  AfterViewInit,
  Component,
  ChangeDetectionStrategy,
  ElementRef,
  HostListener,
  NgZone,
  OnDestroy,
  inject,
  computed,
  signal,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { Store } from '@ngrx/store';
import { selectIsLoggedIn, selectUsername } from '../../store/auth/auth.selectors';
import { AuthActions } from '../../store/auth/auth.actions';
import { toSignal } from '@angular/core/rxjs-interop';
import { UserAvatarComponent } from '../user-avatar/user-avatar.component';
import { UiPreferencesService } from '../../services/ui-preferences.service';
import { ProfileApiService } from '../../services/profile-api.service';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { EmailVerificationService } from '../../services/email-verification.service';

/** One destination in the primary nav. */
interface NavLink {
  path: string;
  label: string;
  /** Home matches every route as a prefix, so only it needs exact matching. */
  exact: boolean;
}

@Component({
  selector: 'app-navbar',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive, UserAvatarComponent, DialogFocusDirective],
  templateUrl: './navbar.component.html',
  styleUrls: ['./navbar.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NavbarComponent implements AfterViewInit, OnDestroy {
  readonly preferences = inject(UiPreferencesService);
  private readonly verification = inject(EmailVerificationService);
  /**
   * The account still has to enter its email code. The bar is on every page, so this is
   * the prompt that survives where the shell banner cannot go (pages that fill the
   * viewport, Home included) and after "Later": a dot on the account control and a
   * "Verify your email" entry in its menu. Neither moves anything on the page.
   */
  readonly needsVerification = computed(() => this.verification.status() === 'unverified');
  readonly navSymbols = ['⌕', '▶', '▤', '▣', '♧', '◇', '?'];
  isLoggedIn$ = this.store.select(selectIsLoggedIn);
  accountOpen = signal(false);
  private readonly accountButton = viewChild<ElementRef<HTMLButtonElement>>('accountButton');

  /**
   * What the store believes the username is.
   *
   * Trusted only as a fallback. Until this was fixed the login effect stored whatever was
   * typed into the sign-in box, and that box accepts an email address — so a session
   * started that way carries an email here, and sessions started before the fix still do
   * until the next sign-in.
   */
  private readonly storedUsername = toSignal(this.store.select(selectUsername), {
    initialValue: null,
  });

  /**
   * The signed-in user's picture, or null for the initial placeholder.
   *
   * Read from the profile service's shared copy rather than fetched here, so changing the
   * photo on the account page updates the bar immediately instead of at the next reload.
   */
  readonly avatarUrl = computed(() => this.profiles.myProfile()?.profile.avatarUrl ?? null);

  /**
   * The username to identify this account by — the profile's, which is authoritative,
   * falling back to the store's only until the profile has loaded.
   */
  readonly accountHandle = computed(
    () => this.profiles.myProfile()?.profile.username ?? this.storedUsername() ?? '',
  );

  /** What the bar actually shows: their chosen display name, else their username. */
  readonly accountName = computed(
    () => this.profiles.myProfile()?.profile.displayName?.trim() || this.accountHandle(),
  );

  /**
   * Where the bar folds, a drawer renders this same list. One
   * array rather than two blocks of markup: the links were about to exist twice, and a
   * destination added to only one of them is a bug that is invisible on whichever width
   * you happen to be developing at.
   */
  readonly navLinks: readonly NavLink[] = [
    { path: '/', label: 'Home', exact: true },
    { path: '/collection', label: 'Collection', exact: false },
    { path: '/deck', label: 'Decks', exact: false },
    { path: '/community', label: 'Community', exact: false },
    // Not behind authGuard, unlike its neighbours: the life counter is for a table that may
    // have nobody signed in at all, and a guard would put a login form in front of a screen
    // whose whole job is to work without one.
    { path: '/tools', label: 'Tools', exact: false },
    { path: '/kb', label: 'Rules', exact: false },
  ];

  menuOpen = signal(false);

  private readonly menuToggle = viewChild<ElementRef<HTMLButtonElement>>('menuToggle');
  private readonly zone = inject(NgZone);
  private foldWatch?: ResizeObserver;

  constructor(
    private store: Store,
    private profiles: ProfileApiService,
  ) {
    // Load the profile once signed in, and drop it on the way out so the next account
    // does not briefly wear the last one's face. Failure is silent on purpose: the bar
    // falls back to the initial, and a toast about it would be noise on every page.
    this.store.select(selectIsLoggedIn).subscribe((loggedIn) => {
      if (!loggedIn) {
        this.profiles.clearMyProfile();
        return;
      }
      if (this.profiles.myProfile() === null) {
        this.profiles.getMyProfile().subscribe({ error: () => undefined });
      }
    });
  }

  /**
   * Once the bar unfolds the drawer is `display: none` and the toggle is gone with it, so an
   * open menu is a state nothing renders and nothing can close — and it does not stay
   * invisible. Open the menu on a narrow window, widen it, narrow it again, and the drawer
   * came back on its own with the toggle still showing its X; meanwhile the open drawer
   * kept the page inert. Folding hides the account button the same way, with its menu.
   *
   * The bar folds on its words, not on a window width (MtgEngine#536): the text size and
   * the font move the point, so no media query can say when. The toggle can — it is drawn
   * exactly while the bar is folded — so its box is what is watched.
   */
  ngAfterViewInit(): void {
    this.foldWatch = new ResizeObserver(([entry]) =>
      this.zone.run(() => {
        if (entry.contentRect.width > 0) this.accountOpen.set(false);
        else this.menuOpen.set(false);
      }),
    );
    this.foldWatch.observe(this.menuToggle()!.nativeElement);
  }

  ngOnDestroy(): void {
    this.foldWatch?.disconnect();
  }

  toggleAccount(): void {
    this.accountOpen.update((v) => !v);
  }

  signOut(): void {
    this.accountOpen.set(false);
    this.menuOpen.set(false);
    this.store.dispatch(AuthActions.logout());
  }

  toggleMenu(): void {
    this.menuOpen.update((v) => !v);
  }

  /**
   * Closed from the scrim, from Escape, and from every link inside it. Tapping the link
   * for the route you are already on does not navigate, so leaving the drawer to a
   * router event would strand it open in exactly that case.
   */
  closeMenu(): void {
    this.menuOpen.set(false);
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(e: MouseEvent): void {
    const target = e.target as HTMLElement;
    if (!target.closest('.account-menu')) {
      this.accountOpen.set(false);
    }
  }

  /**
   * Escape closes whichever is open. The account menu hands focus back to its button —
   * otherwise it is left on a link that no longer exists and the next Tab starts from the
   * top of the page. The drawer needs nothing here: DialogFocusDirective returns focus to
   * the toggle when the drawer is destroyed.
   */
  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.accountOpen()) {
      this.accountOpen.set(false);
      this.accountButton()?.nativeElement.focus();
    }
    this.menuOpen.set(false);
  }
}
