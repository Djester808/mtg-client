import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  Output,
  EventEmitter,
  inject,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { catchError, of } from 'rxjs';
import { CardLanguagesService, LanguageOptionsPipe } from '../../services/card-languages.service';
@Component({
  selector: 'app-copy-language-picker',
  standalone: true,
  imports: [CommonModule, FormsModule, LanguageOptionsPipe],
  template:
    '<label class="copy-language">Card language<select [ngModel]="value" (ngModelChange)="valueChange.emit($event)"><option *ngFor="let language of languages$ | async | languageOptions: value" [value]="language.value">{{language.label}}</option></select></label><span class="copy-language-counts" *ngIf="normalCount != null">{{normalCount}} normal · {{foilCount ?? 0}} foil<span *ngIf="etchedCount"> · {{etchedCount}} etched</span> in this language</span>',
  styleUrls: ['./copy-language-picker.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CopyLanguagePickerComponent {
  @Input() value = 'en';
  @Input() normalCount?: number;
  @Input() foilCount?: number;
  @Input() etchedCount?: number;
  @Output() valueChange = new EventEmitter<string>();
  /** The API's list; until it arrives (or if it fails) the picker offers the current value. */
  readonly languages$ = inject(CardLanguagesService)
    .languages()
    .pipe(catchError(() => of(null)));
}
