import { inject, Injectable } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, map, of } from 'rxjs';
import { SelectMenuOption } from '../../components/select-menu/select-menu.component';
import { CardApiService } from '../../services/card-api.service';

/** One catalog request per binder page. The binder supplies the sets, even off page. */
@Injectable()
export class CollectionSetMenuService {
  private readonly setNames = toSignal(
    inject(CardApiService)
      .getSets()
      .pipe(
        map((sets) => new Map(sets.map((set) => [set.code.toLowerCase(), set.name]))),
        catchError(() => of(undefined)),
      ),
  );

  name(code: string): string {
    return this.setNames()?.get(code.toLowerCase()) ?? code;
  }

  private memo?: {
    source: SelectMenuOption[];
    names: Map<string, string> | undefined;
    options: SelectMenuOption[];
  };

  options(source: SelectMenuOption[]): SelectMenuOption[] {
    const names = this.setNames();
    const memo = this.memo;
    if (memo?.source === source && memo.names === names) return memo.options;

    const options = source.map(({ value, label: code }) => {
      if (value === '__all') return { value, label: code };
      const name = names?.get(value);
      return {
        value,
        iconCode: value,
        buttonLabel: code,
        label: name && name !== code ? `${code} · ${name}` : code,
      };
    });
    this.memo = { source, names, options };
    return options;
  }
}
