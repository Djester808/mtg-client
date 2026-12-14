import { inject, Injectable } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';

const APP_NAME = 'Compleat';

/**
 * Names the browser tab, and the page a screen reader announces, after the page: "My Decks -
 * Compleat". Before this every route was titled "Compleat", so a person with six tabs open, or
 * a screen reader landing on a new page, had nothing to tell one from another.
 *
 * Each route carries its own `title`; a nested route's deepest title wins. A route with none
 * keeps the bare app name rather than "undefined - Compleat".
 */
@Injectable({ providedIn: 'root' })
export class AppTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const page = this.buildTitle(snapshot);
    this.title.setTitle(page ? `${page} - ${APP_NAME}` : APP_NAME);
  }
}
