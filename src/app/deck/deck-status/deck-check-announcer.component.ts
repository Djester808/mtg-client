import {
  ChangeDetectionStrategy,
  Component,
  computed,
  HostBinding,
  inject,
  Input,
  OnChanges,
} from '@angular/core';
import { DeckStatus } from './deck-status';
import { DeckCheckVoice } from './deck-check-voice.service';

/**
 * Says the deck check aloud, as the status button's new words are not announced. What to say is
 * {@link DeckCheckVoice}'s, which the deck page provides; this is the live region it is said in.
 */
@Component({
  selector: 'app-deck-check-announcer',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '{{ said() }}',
})
export class DeckCheckAnnouncerComponent implements OnChanges {
  @HostBinding('class.sr-only') readonly hidden = true;
  @HostBinding('attr.role') readonly role = 'status';
  @Input() deckId = '';
  @Input() status: DeckStatus | null = null;

  private readonly voice = inject(DeckCheckVoice);
  /** Said before this region was on the page: the one before it said that. */
  private readonly since = this.voice.said().turn;
  readonly said = computed(() => {
    const { text, turn } = this.voice.said();
    return turn > this.since ? text : '';
  });

  ngOnChanges(): void {
    this.voice.hear(this.deckId, this.status);
  }
}
