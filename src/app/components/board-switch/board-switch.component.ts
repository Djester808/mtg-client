import { NgFor } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';

/** The three boards a deck's cards sit on. */
export type BoardKey = 'main' | 'side' | 'maybe';

interface Board {
  readonly key: BoardKey;
  /** The short name a narrow switch shows; `suffix` completes it to the full one. */
  readonly short: string;
  readonly suffix: string;
  readonly title: string;
}

const BOARDS: readonly Board[] = [
  { key: 'main', short: 'Main', suffix: 'board', title: 'View main deck cards' },
  { key: 'side', short: 'Side', suffix: 'board', title: 'View sideboard cards' },
  { key: 'maybe', short: 'Maybe', suffix: 'board', title: 'View maybeboard cards' },
];

/**
 * The board switch on the deck page and the forum post (MtgEngine#510, #530): Mainboard,
 * Sideboard, Maybeboard, each with its card count. One of N, so it is the app's segmented
 * control (`ctl-segmented`): one frame, the accent thumb under the board on show, an option
 * `--ctl-h` tall, `aria-pressed` on the board on show, in a group named "Board".
 *
 * It reflows rather than overlapping or panning when the text outgrows its width: full names
 * in a row, then short names ("Main (60)") in a row, then full names stacked. The steps are
 * container queries in `ch` of the option font, so they move with the text size and the face.
 * The page owns the choice and hears a change through `activeChange`.
 */
@Component({
  selector: 'app-board-switch',
  standalone: true,
  imports: [NgFor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="board-tabs"
      role="group"
      aria-label="Board"
      [style.--seg-count]="shown.length"
      [style.--seg-index]="index"
    >
      <span class="ctl-seg-thumb" aria-hidden="true"></span>
      <button
        *ngFor="let board of shown; trackBy: byKey"
        type="button"
        class="board-tab"
        [class.is-bumped]="bumped === board.key"
        [attr.aria-pressed]="active === board.key"
        [title]="board.title"
        (click)="activeChange.emit(board.key)"
      >
        <span class="board-tab-name"
          >{{ board.short }}<span class="board-tab-suffix">{{ board.suffix }}</span></span
        >
        <span class="board-tab-count">({{ counts[board.key] }})</span>
      </button>
    </div>
  `,
  styleUrls: ['./board-switch.component.scss'],
})
export class BoardSwitchComponent {
  /** The boards offered, in this order; the main board is always among them. */
  @Input() set boards(keys: readonly BoardKey[]) {
    this.shown = BOARDS.filter((b) => b.key === 'main' || keys.includes(b.key));
  }
  /** Cards on each board, copies counted. */
  @Input({ required: true }) counts!: Readonly<Record<BoardKey, number>>;
  /** The board on show. */
  @Input({ required: true }) active!: BoardKey;
  /** The board that just received a card; it plays the landing bump. */
  @Input() bumped: BoardKey | null = null;
  /** The board the user picked. */
  @Output() activeChange = new EventEmitter<BoardKey>();

  protected shown: readonly Board[] = BOARDS;

  /** Where the thumb sits: the board on show's place among the options. */
  protected get index(): number {
    return this.shown.findIndex((b) => b.key === this.active);
  }

  protected readonly byKey = (_: number, board: Board): BoardKey => board.key;
}
