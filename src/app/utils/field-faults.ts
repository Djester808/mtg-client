import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { HeldWhilePressed } from './held-while-pressed';
import { describeHttpError } from './http-error.utils';

/** What a form control says about itself (`NgModel` and `FormControl` both do). */
interface Typed {
  touched: boolean | null;
  invalid: boolean | null;
  value: unknown;
}

/**
 * The one sentence under a field that will not do (MtgEngine#893): what the server said about
 * the last thing sent, else the field's own rule once something was typed and the field left.
 * A screen has one of these, so a new request clears the old sentence.
 */
export class FieldFaults {
  /** `field` is null for the form's message, which is under no field. */
  private readonly answer = signal<{
    field: string | null;
    text: string;
    refused: boolean;
    also: readonly string[];
  } | null>(null);

  private readonly rules = new HeldWhilePressed();

  clear(): void {
    this.answer.set(null);
  }

  /**
   * The field's value changed: what the server said was about the old one. The form's message
   * is about the whole form, so any change ends it (MtgEngine#1200).
   */
  changed(field: string): void {
    const answer = this.answer();
    if (answer && (answer.field === null || answer.field === field || answer.also.includes(field)))
      this.clear();
  }

  /** A failed request, shown under `field` (the field's id). */
  set(field: string, error: unknown, fallback: string): void {
    const status = error instanceof HttpErrorResponse ? error.status : 0;
    this.say(field, describeHttpError(error, fallback), status === 400 || status === 409);
  }

  /**
   * `refused`: the server turned down what was typed, so the field is marked wrong too.
   * `also` names the other fields the sentence is about: a change there ends it as well.
   */
  say(field: string, text: string, refused = true, ...also: string[]): void {
    this.answer.set({ field, text, refused, also });
  }

  /** A failure that belongs to no one field, said over the button. */
  sayForm(text: string): void {
    this.answer.set({ field: null, text, refused: false, also: [] });
  }

  formText(): string {
    const answer = this.answer();
    return answer?.field === null ? answer.text : '';
  }

  text(field: string, typed?: Typed, rule = ''): string {
    const answer = this.answer();
    if (answer?.field === field) return answer.text;
    return this.breaksRule(field, typed) ? rule : '';
  }

  /** Whether the field is marked wrong. A lost connection is not the field's fault. */
  bad(field: string, typed?: Typed): boolean {
    const answer = this.answer();
    return (answer?.field === field && answer.refused) || this.breaksRule(field, typed);
  }

  private breaksRule(field: string, typed?: Typed): boolean {
    return this.rules.see(field, !!(typed?.touched && typed.invalid && typed.value));
  }
}
