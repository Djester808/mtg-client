import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { LIMIT_REACHED } from './card-rules';

/** A card's rule words in one line. Faults take the colour around them; a reached limit is muted. */
@Component({
  selector: 'app-rule-words',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@for (word of words(); track word) {
    @if (!$first) {
      ·
    }
    <span [class.is-limit]="word === limit">{{ word }}</span>
  }`,
  styles: `
    /* A line breaks between reasons. Only a reason wider than the whole line breaks inside. */
    span {
      display: inline-block;
      /* A broken reason keeps the sign and the dot beside its first line. */
      vertical-align: top;
    }
    .is-limit {
      color: var(--text-secondary);
    }
  `,
})
export class RuleWordsComponent {
  readonly words = input.required<string[]>();
  protected readonly limit = LIMIT_REACHED;
}
