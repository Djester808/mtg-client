import { Injectable } from '@angular/core';

/** The deck whose Publish window is on screen: it says its own refusal, so no toast (MtgEngine#1128). */
@Injectable({ providedIn: 'root' })
export class PublishWindow {
  deckId: string | null = null;
}
