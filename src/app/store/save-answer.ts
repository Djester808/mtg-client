import { DestroyRef, inject } from '@angular/core';
import { type Action, ActionsSubject, Store } from '@ngrx/store';
import { filter, take, takeUntil } from 'rxjs';
import { ToastService } from '../services/toast.service';
import { sessionChanges } from './session-boundary';

/** What a store write's success or failure carries when somebody is waiting for that write. */
export interface SaveAnswer {
  answers?: number;
  error?: string;
}

let tickets = 0;

/**
 * Sends one store write and waits for its own answer, so the window or field that holds typed
 * text can stay up until the server has it (MtgEngine#1091). The write carries a ticket, its
 * answer names it, and the effects do not toast a failure somebody is waiting for. `done` gets
 * null once accepted, else why not. With the page gone nothing can show that, so it is toasted
 * here; `gone` lets the caller say a success the reader did not see.
 */
export function injectSaveAnswer() {
  const store = inject(Store);
  // The dispatch stream: the store's reducers hear it first, so the state is current in `done`.
  const actions = inject(ActionsSubject);
  const toast = inject(ToastService);
  let gone = false;
  inject(DestroyRef).onDestroy(() => (gone = true));
  return (
    write: (ticket: number) => Action,
    done: (error: string | null, gone: boolean) => void,
  ): void => {
    const ticket = ++tickets;
    actions
      .pipe(
        filter((action) => (action as Action & SaveAnswer).answers === ticket),
        take(1),
        takeUntil(sessionChanges(actions)),
      )
      .subscribe((action) => {
        const error = (action as Action & SaveAnswer).error ?? null;
        if (gone && error) toast.error(error);
        done(error, gone);
      });
    store.dispatch(write(ticket));
  };
}
