import { Injectable } from '@angular/core';
import { CardFinish } from '../../models/collection.models';

/**
 * The finish last used on each card's tile bar, for as long as the page is open
 * (MtgEngine#741). Kept outside the counter because the virtual scroller destroys a tile that
 * leaves the screen, and the bar must open on the same finish when it comes back.
 */
@Injectable({ providedIn: 'root' })
export class LastFinishService {
  private readonly used = new Map<string, CardFinish>();

  get(card: string): CardFinish | undefined {
    return this.used.get(card);
  }

  set(card: string, finish: CardFinish): void {
    this.used.set(card, finish);
  }
}
