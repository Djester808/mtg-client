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
    /* A line breaks between reasons, never inside one. */
    span {
      white-space: nowrap;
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
