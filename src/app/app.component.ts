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
      <app-navbar />
      <div class="app-content">
        <router-outlet />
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
      .app-content {
        height: calc(100dvh - 52px);
        margin-top: 52px;
        overflow-y: auto;
      }
    `,
  ],
})
export class AppComponent {
  readonly introVisible = signal(true);

  ngOnInit(): void {
    this.introVisible.set(true);
  }
  readonly preferences = inject(UiPreferencesService);
  private readonly router = inject(Router);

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
