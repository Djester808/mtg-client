import { TestBed } from '@angular/core/testing';
import { type Action, ActionsSubject } from '@ngrx/store';

/** A spied `dispatch`, without jasmine's types: the app's own compile reads this folder. */
interface Sent {
  calls: { mostRecent(): { args: unknown[] } };
}

/** The server's answer to the last write a mocked store was sent: accepted, or `error`. */
export function answerSave(dispatch: unknown, error?: string): void {
  const { ticket } = (dispatch as Sent).calls.mostRecent().args[0] as { ticket: number };
  const answer = { type: '[Test] Save Answered', answers: ticket, ...(error && { error }) };
  TestBed.inject(ActionsSubject).next(answer as Action);
}
