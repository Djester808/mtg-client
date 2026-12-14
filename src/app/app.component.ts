import { CollectionUndoComponent } from './components/collection-undo/collection-undo.component';
import { Component, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, take } from 'rxjs';
import { CommonModule } from '@angular/common';
import { BrandIntroComponent } from './components/brand-intro/brand-intro.component';
import { UiPreferencesService } from './services/ui-preferences.service';
import { NavbarComponent } from './components/navbar/navbar.component';
import { ToastContainerComponent } from './components/toast/toast-container.component';
import { KeywordSheetComponent } from './components/keyword-sheet/keyword-sheet.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CollectionUndoComponent,
    CommonModule,
    BrandIntroComponent,
    RouterOutlet,
    NavbarComponent,
    ToastContainerComponent,
    KeywordSheetComponent,
  ],
  template: `
    <app-brand-intro *ngIf="introVisible()" (completed)="introVisible.set(false)" />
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
        <router-outlet />
      </main>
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
      .app-content {
        height: calc(100dvh - 52px);
        margin-top: 52px;
        overflow-y: auto;
      }
      /* Focus only ever lands here from the skip link, which already says where it went;
         a ring around the whole page would be noise. tabindex=-1 keeps it out of Tab. */
      .app-content:focus {
        outline: none;
      }
      /* Off-screen until a keyboard reaches it, then over the bar, top-left, where the
         eye starts. Pinned rather than in flow so showing it moves nothing. */
      .skip-link {
        position: fixed;
        top: 4px;
        left: 8px;
        z-index: 1100;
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
        transform: translateY(-200%);
      }
      .skip-link:focus-visible {
        transform: none;
        outline: 2px solid var(--text-primary);
        outline-offset: 2px;
      }
    `,
  ],
})
export class AppComponent {
  readonly introVisible = signal(true);
  readonly preferences = inject(UiPreferencesService);
  private readonly router = inject(Router);

  /**
   * Moves focus into the page rather than letting the browser follow the fragment: the
   * router would treat "#main" as a navigation, and the content scrolls inside
   * .app-content, not the document, so a fragment jump would not reach it anyway.
   */
  skipToContent(event: Event, main: HTMLElement): void {
    event.preventDefault();
    main.focus();
  }

  constructor() {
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
