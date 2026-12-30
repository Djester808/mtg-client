import { ChangeDetectionStrategy, Component, HostBinding, input } from '@angular/core';

/** The one mark for a card that breaks a rule: a named triangle, with the words on hover. */
@Component({
  selector: 'app-rule-mark',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The tip sits on the hidden icon: on the named image it would be read a second time.
  template: `<i class="bi bi-exclamation-triangle-fill" aria-hidden="true" [title]="words()"></i>`,
})
export class RuleMarkComponent {
  readonly words = input.required<string>();

  @HostBinding('class.rule-mark') protected readonly mark = true;
  @HostBinding('attr.role') protected readonly role = 'img';
  @HostBinding('attr.aria-label') protected get label() {
    return this.words();
  }
}
