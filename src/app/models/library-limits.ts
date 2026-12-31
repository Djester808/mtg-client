import { Validators } from '@angular/forms';

/** MtgEngine's collection, deck (including import) and deck folder requests. */
export const libraryLimits = {
  name: 200,
  description: 4000,
  folder: 60,
  notes: 8000,
} as const;

/** The length is the field's own `[maxlength]`, which validates too. */
export const nameValidators = [Validators.required, Validators.pattern(/\S/)];
