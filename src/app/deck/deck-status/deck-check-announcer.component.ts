import {
  ChangeDetectionStrategy,
  Component,
  HostBinding,
  Input,
  OnChanges,
  OnDestroy,
  signal,
  SimpleChanges,
} from '@angular/core';
import { DeckStatus } from './deck-status';

/** A check that answers sooner than this is not worth saying. */
const SAY_CHECKING_AFTER_MS = 1000;

/**
 * Says the deck check aloud, as the status button's new words are not announced: a slow check, a
 * result that differs from the last one, and a failure. Not every edit.
 */
@Component({
  selector: 'app-deck-check-announcer',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '{{ said() }}',
})
export class DeckCheckAnnouncerComponent implements OnChanges, OnDestroy {
  @HostBinding('class.sr-only') readonly hidden = true;
  @HostBinding('attr.role') readonly role = 'status';
  @Input() deckId = '';
  @Input() status: DeckStatus | null = null;

  readonly said = signal('');
  /** The last result the reader knows of: said here, or on screen when the deck opened. */
  private known?: string;
  private saidChecking = false;
  private timer?: ReturnType<typeof setTimeout>;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['deckId']) this.reset();
    const status = this.status;
    if (status?.state === 'checking') {
      this.timer ??= setTimeout(() => {
        this.saidChecking = true;
        this.said.set('Checking the deck');
      }, SAY_CHECKING_AFTER_MS);
      return;
    }
    this.stop();
    if (!status) return;
    const result = status.state === 'failed' ? 'Deck check failed' : status.label;
    if (this.known !== undefined && (result !== this.known || this.saidChecking))
      this.said.set(result);
    this.known = result;
    this.saidChecking = false;
  }

  ngOnDestroy(): void {
    this.stop();
  }

  private reset(): void {
    this.stop();
    this.known = undefined;
    this.saidChecking = false;
    this.said.set('');
  }

  private stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}
