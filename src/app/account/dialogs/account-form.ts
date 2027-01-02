import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Directive, EventEmitter, Output, WritableSignal, inject, signal } from '@angular/core';
import { FormControl } from '@angular/forms';
import { Observable } from 'rxjs';
import { SignOutService } from '../../services/sign-out.service';
import { FieldFaults } from '../../utils/field-faults';
import { describeHttpError } from '../../utils/http-error.utils';

/** One typed field of an account form: its id, and the words for what is wrong with it. */
export class Field {
  readonly control = new FormControl('', { nonNullable: true });

  constructor(
    readonly id: string,
    /** Said when the button is pressed and it is still empty. */
    readonly missing: string,
    /** Said when what was typed breaks the field's rule. */
    readonly rule: string,
    /** A rule the field's own attributes cannot say (the account's name, typed exactly). */
    private readonly extra: (value: string) => boolean = () => true,
  ) {}

  get ok(): boolean {
    return this.control.valid && this.extra(this.control.value);
  }

  // With `invalid` and `value`, the field is what {@link FieldFaults} reads: the template asks
  // on every check, so nothing is built to answer it.
  get touched(): boolean {
    return this.control.touched;
  }

  get invalid(): boolean {
    return !this.ok;
  }

  get value(): string {
    return this.control.value;
  }
}

/**
 * What the five account forms share (MtgEngine#1200): the button stays on and a press with
 * something missing marks the field; a refusal stands under the field it is about and anything
 * else over the buttons; the typed text stays. The form dies with its window, so a password
 * typed into it is gone once it closes.
 */
@Directive()
export abstract class AccountForm {
  @Output() readonly closed = new EventEmitter<void>();

  readonly faults = new FieldFaults();
  readonly busy = signal(false);
  protected readonly signOut = inject(SignOutService);
  private readonly attempted = signal(false);
  private readonly document = inject(DOCUMENT);
  private fields: readonly Field[] = [];

  /** Names the form's fields, in the order a press looks through them. */
  protected watch(...fields: Field[]): void {
    this.fields = fields;
    for (const field of fields)
      field.control.valueChanges.subscribe(() => this.faults.changed(field.id));
  }

  error(field: Field): string | null {
    const said = this.faults.text(field.id, field, field.rule);
    if (said) return said;
    if (!this.attempted() || field.ok) return null;
    return field.control.value ? field.rule : field.missing;
  }

  bad(field: Field): true | null {
    return this.faults.bad(field.id, field) || (this.attempted() && !field.ok) || null;
  }

  submit(): void {
    if (this.busy()) return;
    this.attempted.set(true);
    const wrong = this.fields.find((field) => !field.ok);
    if (wrong) this.focus(wrong);
    else this.send();
  }

  /** By id: the window stands on the body, outside this component's element. */
  protected focus(field: Field): void {
    this.document.getElementById(field.id)?.focus();
  }

  protected abstract send(): void;

  /** One request. `under` names the field a refusal is about, from the server's words. */
  protected run<T>(
    request: Observable<T>,
    fallback: string,
    under: (reason: string) => string,
    done: (value: T) => void,
    waiting: WritableSignal<boolean> = this.busy,
  ): void {
    waiting.set(true);
    this.faults.clear();
    request.subscribe({
      next: (value) => {
        waiting.set(false);
        done(value);
      },
      error: (error: unknown) => {
        waiting.set(false);
        const reason = describeHttpError(error, fallback);
        const status = error instanceof HttpErrorResponse ? error.status : 0;
        if (status === 400 || status === 409) this.faults.set(under(reason), error, fallback);
        else this.faults.sayForm(reason);
      },
    });
  }

  /** A change that ends the session: the sign-in page says why. */
  protected change(
    request: Observable<void>,
    why: string,
    under: (reason: string) => string,
  ): void {
    const asked = this.signOut.asked();
    this.run(request, 'That change could not be saved.', under, () => {
      // An answer to another session changes nothing here, so the window just closes.
      if (!this.signOut.after(asked, why)) this.closed.emit();
    });
  }
}
