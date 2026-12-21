import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  Output,
  EventEmitter,
  inject,
} from '@angular/core';
import { catchError, of } from 'rxjs';
import { CardLanguagesService, LanguageOptionsPipe } from '../../services/card-languages.service';
import { SelectMenuComponent } from '../select-menu/select-menu.component';
import { FinishPipe } from '../../pipes/finish.pipe';

/**
 * The language the + and − buttons beside it add and remove copies in. It is not the language
 * of copies already owned: the card modal's Owned details sets that, under its own label.
 */
@Component({
  selector: 'app-copy-language-picker',
  standalone: true,
  imports: [CommonModule, SelectMenuComponent, LanguageOptionsPipe, FinishPipe],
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
    <span class="copy-language-counts" *ngIf="normalCount != null"
      >{{ normalCount }} {{ ('nonfoil' | finish).short }} · {{ foilCount ?? 0 }}
      {{ ('foil' | finish).short
      }}<span *ngIf="etchedCount"> · {{ etchedCount }} {{ ('etched' | finish).short }}</span> in
      this language</span
    >
  `,
  styleUrls: ['./copy-language-picker.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CopyLanguagePickerComponent {
  @Input() value = 'en';
  @Input() normalCount?: number;
  @Input() foilCount?: number;
  @Input() etchedCount?: number;
  @Output() valueChange = new EventEmitter<string>();
  readonly label = 'Add or remove copies in';
  /** The API's list; until it arrives (or if it fails) the picker offers the current value. */
  readonly languages$ = inject(CardLanguagesService)
    .languages()
    .pipe(catchError(() => of(null)));
}
