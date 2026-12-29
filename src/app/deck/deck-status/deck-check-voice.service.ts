import { Injectable, OnDestroy, signal } from '@angular/core';
import { DeckStatus } from './deck-status';

/** A check that answers sooner than this is not worth saying. */
const SAY_CHECKING_AFTER_MS = 1000;

/**
 * What the reader has been told about the deck check. The page's announcer and Build's come and
 * go with Build and the screen's width, so the memory is here and outlives them: a slow check,
 * a result that differs from the last one, and a failure are each said once. Not every edit.
 */
@Injectable()
export class DeckCheckVoice implements OnDestroy {
  /** The last thing said. `turn` counts them, so a new announcer does not repeat an old one. */
  readonly said = signal({ text: '', turn: 0 });
  private deckId?: string;
  /** The last result the reader knows of: said here, or on screen when the deck opened. */
  private known?: string;
  private saidChecking = false;
  private timer?: ReturnType<typeof setTimeout>;

  hear(deckId: string, status: DeckStatus | null): void {
    if (deckId !== this.deckId) this.reset(deckId);
    if (status?.state === 'checking') {
      if (!this.saidChecking)
        this.timer ??= setTimeout(() => {
          this.saidChecking = true;
          this.say('Checking the deck');
        }, SAY_CHECKING_AFTER_MS);
      return;
    }
    this.stop();
    if (!status) return;
    const result = status.state === 'failed' ? 'Deck check failed' : status.label;
    if (this.known !== undefined && (result !== this.known || this.saidChecking)) this.say(result);
    this.known = result;
    this.saidChecking = false;
  }

  ngOnDestroy(): void {
    this.stop();
  }

  private say(text: string): void {
    this.said.update(({ turn }) => ({ text, turn: turn + 1 }));
  }

  private reset(deckId: string): void {
    this.stop();
    this.deckId = deckId;
    this.known = undefined;
    this.saidChecking = false;
    this.say('');
  }

  private stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}
