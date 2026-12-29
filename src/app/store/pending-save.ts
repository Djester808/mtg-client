import type { Action } from '@ngrx/store';
import type { ToastService } from '../services/toast.service';
import type { injectSaveAnswer } from './save-answer';

/** How a save the reader stopped waiting for ended: null once accepted, else why not. */
type Told = (error: string | null) => void;

/** Says how a rename ended whose field has gone, naming it. */
export const toldRename =
  (toast: ToastService, name: string): Told =>
  (error) => {
    if (error) toast.error(`“${name}” wasn’t saved. ${error}`);
    else toast.show(`Renamed to “${name}”.`, 'success');
  };

/**
 * The save behind one window or rename field that holds typed text (MtgEngine#1091): it stays
 * up, busy, until the server accepts, and on a failure keeps the text and says why.
 */
export class PendingSave {
  busy = false;
  /** Busy for half a second: long enough to say so without the page jumping on a quick one. */
  saying = false;
  /** Busy for 5 seconds with no answer: nothing holds the reader any longer, the save goes on. */
  slow = false;
  error = '';
  /** It failed with its window closed, so the reason and the text are still owed a showing. */
  unseen = false;
  private refused: string | null = null;
  private detach: (told: Told) => void = () => undefined;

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
   * Stops waiting for a slow save, so its field can go and another can be saved: `told` hears
   * how it ends. False while the save is still young enough to wait for.
   */
  release(told: Told): boolean {
    if (!this.slow) return false;
    this.detach(told);
    this.busy = this.saying = this.slow = false;
    return true;
  }

  /** The session ended: its saves are never answered here and its text is nobody else's. */
  forget(): void {
    this.detach(() => undefined);
    this.busy = this.saying = this.slow = this.unseen = false;
    this.reset();
  }

  /**
   * `left` is a save asked for by leaving the field: what was just refused is not sent again
   * that way, only by Enter. `saved` also runs with the page gone, and is told so; `failed`
   * runs with the page still there, for a caller whose window may no longer show the reason.
   */
  run(
    typed: string,
    write: (ticket: number) => Action,
    saved: (gone: boolean) => void,
    left = false,
    failed?: (error: string) => void,
  ): void {
    if (this.busy || (left && typed === this.refused)) return;
    this.busy = true;
    this.error = '';
    let told: Told | null = null;
    const saying = setTimeout(() => {
      this.saying = true;
      this.changed();
    }, 500);
    const slow = setTimeout(() => {
      this.slow = true;
      this.changed();
    }, 5000);
    const stopClocks = () => {
      clearTimeout(saying);
      clearTimeout(slow);
    };
    this.detach = (listener) => {
      told = listener;
      stopClocks();
    };
    this.send(write, (error, gone) => {
      // With the page gone a failure has been toasted already.
      if (told) {
        if (!gone || !error) told(error);
        return;
      }
      stopClocks();
      this.busy = this.saying = this.slow = false;
      if (error) {
        this.error = error;
        this.refused = typed;
        if (!gone) failed?.(error);
      } else saved(gone);
      if (!gone) this.changed();
    });
  }
}
