import type { Action } from '@ngrx/store';
import type { injectSaveAnswer } from './save-answer';

/**
 * The save behind one window or rename field that holds typed text (MtgEngine#1091): it stays
 * up, busy, until the server accepts, and on a failure keeps the text and says why.
 */
export class PendingSave {
  busy = false;
  error = '';
  private refused: string | null = null;

  constructor(
    private readonly send: ReturnType<typeof injectSaveAnswer>,
    private readonly changed: () => void,
  ) {}

  /** A window or field that opens anew says nothing about the last one. */
  reset(): void {
    this.error = '';
    this.refused = null;
  }

  /**
   * `left` is a save asked for by leaving the field: what was just refused is not sent again
   * that way, only by Enter. `saved` also runs with the page gone, and is told so.
   */
  run(
    typed: string,
    write: (ticket: number) => Action,
    saved: (gone: boolean) => void,
    left = false,
  ): void {
    if (this.busy || (left && typed === this.refused)) return;
    this.busy = true;
    this.error = '';
    this.send(write, (error, gone) => {
      this.busy = false;
      if (error) {
        this.error = error;
        this.refused = typed;
      } else saved(gone);
      if (!gone) this.changed();
    });
  }
}
