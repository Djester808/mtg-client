import { DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormGroup } from '@angular/forms';
import { Store } from '@ngrx/store';
import { filter } from 'rxjs';
import { selectAuthError } from '../store/auth/auth.selectors';
import { FieldFaults } from '../utils/field-faults';

/**
 * What the server said about this page's own send (MtgEngine#1200). The store keeps the last
 * failure, so a page that has sent nothing shows none of it: another form's stays behind.
 * A change to a field ends what was said about it. Call it in a field initializer.
 *
 * @param place Puts the sentence under its field, or over the button.
 */
export function serverFaults(
  form: FormGroup,
  place: (faults: FieldFaults, sentence: string) => void,
): { faults: FieldFaults; sending: () => void } {
  const faults = new FieldFaults();
  const destroyed = inject(DestroyRef);
  let sent = false;
  inject(Store)
    .select(selectAuthError)
    .pipe(
      filter(() => sent),
      takeUntilDestroyed(destroyed),
    )
    .subscribe((sentence) => (sentence ? place(faults, sentence) : faults.clear()));
  for (const [name, control] of Object.entries(form.controls))
    control.valueChanges.pipe(takeUntilDestroyed(destroyed)).subscribe(() => faults.changed(name));
  return {
    faults,
    sending: () => {
      sent = true;
      faults.clear();
    },
  };
}
