import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';
import { EmailVerificationService } from '../../services/email-verification.service';
import { fillsViewport } from '../../shared/fills-viewport';

const VERIFY_PATH = '/account/security';

/**
 * Tells a signed-in, unverified account where to enter its code. Not shown on the page that
 * holds the form or on a page that fills the viewport, and put away for the session with
 * "Later": the status stays on Settings and on Account & security.
 */
@Component({
  selector: 'app-email-verification-banner',
  standalone: true,
  imports: [RouterLink],
  template: `@if (visible()) {
    <aside class="verify-banner" aria-labelledby="verify-banner-title">
      <i class="bi bi-envelope-exclamation" aria-hidden="true"></i>
      <div class="verify-banner-text">
        <strong id="verify-banner-title">Verify your email</strong>
        <span
          >We sent a six-digit code to
          <span class="verify-banner-email">{{ verification.account()?.email }}</span
          >.</span
        >
      </div>
      <div class="verify-banner-actions">
        <a [routerLink]="verifyPath" fragment="email-verification">Enter code</a
        ><button type="button" (click)="verification.dismissBanner()">Later</button>
      </div>
    </aside>
  }`,
  styleUrls: ['./email-verification-banner.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EmailVerificationBannerComponent {
  readonly verification = inject(EmailVerificationService);
  readonly verifyPath = VERIFY_PATH;
  private readonly router = inject(Router);
  /** False on the form's own page and on pages that fill the viewport (see FILLS_VIEWPORT). */
  private readonly pageHasRoom = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map(() => this.roomOnCurrentPage()),
    ),
    { initialValue: this.roomOnCurrentPage() },
  );
  readonly visible = computed(
    () =>
      this.verification.status() === 'unverified' &&
      !this.verification.bannerDismissed() &&
      this.pageHasRoom(),
  );

  private roomOnCurrentPage(): boolean {
    return (
      this.router.url.split(/[?#]/)[0] !== VERIFY_PATH &&
      !fillsViewport(this.router.routerState.snapshot.root)
    );
  }
}
