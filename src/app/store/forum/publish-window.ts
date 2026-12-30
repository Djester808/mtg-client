import { Injectable } from '@angular/core';

/** Whether the Publish window is on screen: it says a refusal itself, so no toast (MtgEngine#1128). */
@Injectable({ providedIn: 'root' })
export class PublishWindow {
  open = false;
}
