import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  HostBinding,
  Input,
  Output,
  EventEmitter,
  inject,
} from '@angular/core';
import { catchError, of } from 'rxjs';
import { CardLanguagesService, LanguageOptionsPipe } from '../../services/card-languages.service';
import { SelectMenuComponent } from '../select-menu/select-menu.component';

/**
 * The language the + and − buttons beside it add and remove copies in. It is not the language
 * of copies already owned: the card modal's Owned details sets that, under its own label.
 */
@Component({
  selector: 'app-copy-language-picker',
  standalone: true,
  imports: [CommonModule, SelectMenuComponent, LanguageOptionsPipe],
  template: `
    <div class="copy-language">
      <span class="copy-language-label" aria-hidden="true">{{ label }}</span>
      <app-select-menu
        [ariaLabel]="label"
        [options]="languages$ | async | languageOptions: value"
        [value]="value"
        (valueChange)="valueChange.emit($event)"
      ></app-select-menu>
    </div>
  `,
  styleUrls: ['./copy-language-picker.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CopyLanguagePickerComponent {
  @Input() value = 'en';
  /** The caption, and the select's name. The card modal's counter row says "Language". */
  @Input() label = 'Add or remove copies in';
  /** Drawn as a row of the finish counter's grid: the label left, the select right. */
  @Input() @HostBinding('class.is-row') row = false;
  @Output() valueChange = new EventEmitter<string>();
  /** The API's list; until it arrives (or if it fails) the picker offers the current value. */
  readonly languages$ = inject(CardLanguagesService)
    .languages()
    .pipe(catchError(() => of(null)));
}
