import { CollectionUndoComponent } from './components/collection-undo/collection-undo.component';
import { EmailVerificationBannerComponent } from './components/email-verification-banner/email-verification-banner.component';
import { Component, ElementRef, inject, OnInit, ViewChild } from '@angular/core';
import { IntroState } from './shared/intro-state';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, take } from 'rxjs';
import { CommonModule } from '@angular/common';
import { BrandIntroComponent } from './components/brand-intro/brand-intro.component';
import { UiPreferencesService } from './services/ui-preferences.service';
import { NavbarComponent } from './components/navbar/navbar.component';
import { ToastContainerComponent } from './components/toast/toast-container.component';
import { KeywordSheetComponent } from './components/keyword-sheet/keyword-sheet.component';
import { RouteFocusService } from './shared/route-focus.service';
import { OfflineNoticeService } from './shared/offline-notice.service';
import { ServerReachProbe } from './shared/server-reach-probe.service';
import { AccountSwitch } from './services/account-switch.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CollectionUndoComponent,
    CommonModule,
    EmailVerificationBannerComponent,
    BrandIntroComponent,
    RouterOutlet,
    NavbarComponent,
    ToastContainerComponent,
    KeywordSheetComponent,
  ],
  template: `
    <app-brand-intro *ngIf="introVisible()" (completed)="introDone()" />
    <div class="app-shell" [attr.inert]="introVisible() ? '' : null">
      <a class="skip-link" href="#main" (click)="skipToContent($event, main)">Skip to content</a>
      <app-navbar #nav />
      <main
        #main
        id="main"
        class="app-content"
        tabindex="-1"
        [attr.inert]="nav.menuOpen() ? '' : null"
      >
        <app-email-verification-banner />
        <router-outlet />
      </main>
      <!-- Route changes on a page with no h1 are read out from here (RouteFocusService). It
           is in the page from the start: a region created with its text is not announced. -->
      <div class="sr-only" aria-live="polite" aria-atomic="true">
        {{ routeFocus.announcement() }}
      </div>
      <app-toast-container />
      <app-collection-undo />
      <app-keyword-sheet />
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        height: 100dvh;
      }
      .app-shell {
        display: flow-root;
        height: 100%;
      }
      /* Starts at the bar's bottom edge and keeps the page off a landscape phone's notch and
         rounded corners. The bottom inset is left to the scroll: content passes under the
         home indicator and scrolls clear of it, as a native list does. */
      .app-content {
        height: calc(100dvh - var(--nav-top));
        margin-top: var(--nav-top);
        padding-left: var(--safe-left);
        padding-right: var(--safe-right);
        overflow-y: auto;
      }
      /* Focus lands here from the skip link, which already says where it went, and after a
         navigation to a page with no h1; a ring around the whole page would be noise.
         tabindex=-1 keeps it out of Tab. */
      .app-content:focus {
        outline: none;
      }
      /* Off-screen until a keyboard reaches it, then over the bar, top-left, where the
         eye starts. Pinned rather than in flow so showing it moves nothing. Its layer is
         set in global.scss: these inline styles are plain CSS and cannot read _layers.scss. */
      .skip-link {
        position: fixed;
        top: calc(4px + var(--safe-top));
        left: calc(8px + var(--safe-left));
        display: inline-flex;
        align-items: center;
        min-height: 44px;
        padding: 0 16px;
        border-radius: 8px;
        background: var(--gold);
        color: #fff;
        font-family: var(--font-display);
        font-size: calc(12px * var(--text-scale, 1));
        font-weight: 700;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        text-decoration: none;
        /* Lifted past its own top offset, notch included, so no sliver of it shows. */
        transform: translateY(calc(-100% - 8px - var(--safe-top)));
      }
      .skip-link:focus-visible {
        transform: none;
        outline: 2px solid var(--text-primary);
        outline-offset: 2px;
      }
    `,
  ],
})
export class AppComponent implements OnInit {
  readonly introVisible = inject(IntroState).playing;
  readonly preferences = inject(UiPreferencesService);
  readonly routeFocus = inject(RouteFocusService);
  private readonly router = inject(Router);
  private readonly accountSwitch = inject(AccountSwitch);
  @ViewChild('main', { static: true }) private readonly main!: ElementRef<HTMLElement>;

  /**
   * Moves focus into the page rather than letting the browser follow the fragment: the
   * router would treat "#main" as a navigation, and the content scrolls inside
   * .app-content, not the document, so a fragment jump would not reach it anyway.
   */
  skipToContent(event: Event, main: HTMLElement): void {
    event.preventDefault();
    main.focus();
  }

  ngOnInit(): void {
    this.routeFocus.watch(this.main.nativeElement);
  }

  /** What the intro covered can be said now. */
  introDone(): void {
    this.introVisible.set(false);
    this.accountSwitch.announce();
  }

  constructor() {
    // The intro plays on every load.
    this.introVisible.set(true);
    inject(OfflineNoticeService).watch();
    inject(ServerReachProbe).start();
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        take(1),
      )
      .subscribe((event) => {
        if (event.urlAfterRedirects === '/' && this.preferences.state().startup !== '/')
          void this.router.navigateByUrl(this.preferences.state().startup);
      });
  }
}
