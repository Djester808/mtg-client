import { HttpErrorResponse } from '@angular/common/http';
import { FieldFaults } from './field-faults';

describe('What is said under a field', () => {
  const refusal = (status: number, detail: string) =>
    new HttpErrorResponse({ status, error: { detail } });
  const typed = { touched: true, invalid: true, value: 'x' };

  it('says the server answer under its own field only, and marks a refusal', () => {
    const faults = new FieldFaults();
    faults.set('current-password', refusal(400, 'Current password is incorrect.'), 'fallback');
    expect(faults.text('current-password')).toBe('Current password is incorrect.');
    expect(faults.bad('current-password')).toBeTrue();
    expect(faults.text('new-password')).toBe('');
    expect(faults.bad('new-password')).toBeFalse();
    faults.set('new-email', refusal(409, 'That email address is already in use.'), 'fallback');
    expect(faults.bad('new-email')).toBeTrue();
    expect(faults.text('current-password')).withContext('one answer at a time').toBe('');
    faults.clear();
    expect(faults.text('new-email')).toBe('');
    expect(faults.bad('new-email')).toBeFalse();
  });

  it('does not mark a field wrong when the failure was not about what was typed', () => {
    const faults = new FieldFaults();
    faults.set('new-email', new Error('offline'), 'That change could not be saved.');
    expect(faults.text('new-email')).toBe('That change could not be saved.');
    expect(faults.bad('new-email')).toBeFalse();
    faults.set('new-email', refusal(500, 'boom'), 'fallback');
    expect(faults.bad('new-email')).toBeFalse();
  });

  it('says the field own rule only once something was typed and the field left', () => {
    const faults = new FieldFaults();
    expect(faults.text('code', typed, 'Six digits.')).toBe('Six digits.');
    expect(faults.bad('code', typed)).toBeTrue();
    for (const quiet of [
      { ...typed, touched: false },
      { ...typed, invalid: false },
      { ...typed, value: '' },
    ]) {
      expect(faults.text('code', quiet, 'Six digits.')).toBe('');
      expect(faults.bad('code', quiet)).toBeFalse();
    }
    faults.say('code', 'Taken.');
    expect(faults.text('code', typed, 'Six digits.'))
      .withContext('the answer wins')
      .toBe('Taken.');
  });
});
