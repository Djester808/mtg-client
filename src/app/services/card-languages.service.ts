import { Injectable, Pipe, PipeTransform, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, shareReplay } from 'rxjs';
import { SelectMenuOption } from '../components/select-menu/select-menu.component';

/** One language a card can be in: its Scryfall code and the name to show (MtgEngine#121). */
export interface CardLanguage {
  code: string;
  name: string;
}

/**
 * The card languages the API accepts, from `GET /api/collections/languages`. The API's list is
 * the only one: the client keeps no copy, so a code added there appears here with no release.
 */
@Injectable({ providedIn: 'root' })
export class CardLanguagesService {
  private readonly http = inject(HttpClient);
  private list$: Observable<CardLanguage[]> | null = null;

  /**
   * Fetched once and shared. A failed fetch is not kept: `shareReplay` resets on an error, so
   * the next caller asks again.
   */
  languages(): Observable<CardLanguage[]> {
    this.list$ ??= this.http.get<CardLanguage[]>('/api/collections/languages').pipe(shareReplay(1));
    return this.list$;
  }
}

/**
 * The language list as select options, named. A stored value the list does not know (or any
 * value while the list is still loading or failed) stays first, as its code, so showing the
 * picker never changes what is saved. A filter can prepend an explicit reset option.
 */
@Pipe({ name: 'languageOptions', standalone: true })
export class LanguageOptionsPipe implements PipeTransform {
  transform(list: CardLanguage[] | null, current: string, anyLabel?: string): SelectMenuOption[] {
    const options = (list ?? []).map((l) => ({ value: l.code, label: l.name }));
    if ((!anyLabel || current) && !options.some((o) => o.value === current)) {
      options.unshift({ value: current, label: current });
    }
    if (anyLabel) options.unshift({ value: '', label: anyLabel });
    return options;
  }
}
