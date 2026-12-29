import { Injectable, signal } from '@angular/core';

/**
 * Whether the brand intro still covers the app, which is inert under it. The app shell sets it;
 * anything that would open or take focus on arrival waits for it to end.
 */
@Injectable({ providedIn: 'root' })
export class IntroState {
  readonly playing = signal(false);
}
