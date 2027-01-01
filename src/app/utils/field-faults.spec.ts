import { HttpErrorResponse } from '@angular/common/http';
import { FieldFaults } from './field-faults';
import { endPress } from './held-while-pressed';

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

  it('drops the server answer when its own field changes, not another', () => {
    const faults = new FieldFaults();
    faults.say('new-username', 'That username is taken.');
    faults.changed('current-password');
    expect(faults.text('new-username')).toBe('That username is taken.');
    faults.changed('new-username');
    expect(faults.text('new-username', typed, 'The rule.')).toBe('The rule.');
  });

  it('keeps what it showed while a press is on, and catches up when it is let go', (done) => {
    const faults = new FieldFaults();
    const mouse = (type: string) => window.dispatchEvent(new MouseEvent(type, { button: 0 }));
    expect(faults.text('old', typed, 'Old.')).toBe('Old.');
    mouse('mousedown');
    expect(faults.text('new', typed, 'New.'))
      .withContext('not mid-press')
      .toBe('');
    expect(faults.text('old', { ...typed, invalid: false }, 'Old.'))
      .withContext('nor taken away mid-press')
      .toBe('Old.');
    mouse('mouseup');
    setTimeout(() => {
      expect(faults.text('new', typed, 'New.')).toBe('New.');
      done();
    });
  });

  const pointerDown = () =>
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));

  it('shows a sentence after a press that was never released is ended', () => {
    const faults = new FieldFaults();
    pointerDown();
    expect(faults.text('code', typed, 'Held.')).toBe('');
    endPress();
    expect(faults.text('code', typed, 'Held.')).toBe('Held.');
  });

  it('ends the press when the window loses focus, not when a field does', () => {
    const faults = new FieldFaults();
    const field = document.body.appendChild(document.createElement('input'));
    field.focus();
    pointerDown();
    field.blur();
    expect(faults.text('code', typed, 'Held.'))
      .withContext('a field blurred')
      .toBe('');
    window.dispatchEvent(new FocusEvent('blur'));
    expect(faults.text('code', typed, 'Held.')).toBe('Held.');
    field.remove();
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
