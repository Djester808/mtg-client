import { TestBed } from '@angular/core/testing';
import { type Action, ActionsSubject } from '@ngrx/store';

/** A spied `dispatch`, without jasmine's types: the app's own compile reads this folder. */
interface Sent {
  calls: { mostRecent(): { args: unknown[] }; argsFor(call: number): unknown[] };
}

/** The server's answer to the last write a mocked store was sent, or to number `call`. */
export function answerSave(dispatch: unknown, error?: string, call?: number): void {
  const { calls } = dispatch as Sent;
  const args = call === undefined ? calls.mostRecent().args : calls.argsFor(call);
  const { ticket } = args[0] as { ticket: number };
  const answer = { type: '[Test] Save Answered', answers: ticket, ...(error && { error }) };
  TestBed.inject(ActionsSubject).next(answer as Action);
}
