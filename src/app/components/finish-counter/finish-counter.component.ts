import { CommonModule, DOCUMENT } from '@angular/common';
import {
  AfterViewChecked,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  inject,
} from '@angular/core';
import { animate, style, transition, trigger } from '@angular/animations';
import {
  FinishCounts,
  FinishInfo,
  addableFinishes,
  finishInfo,
  finishQuantity,
  ownedFinishes,
} from '../../models/card-finishes';
import { CardFinish } from '../../models/collection.models';
import { SelectMenuComponent, SelectMenuOption } from '../select-menu/select-menu.component';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { motionReduced } from '../../shared/reorder-motion.directive';

/** One press of a counter: `delta` copies of `finish` (+1 or −1). */
export interface FinishChange {
  finish: CardFinish;
  delta: number;
}

/** Where focus goes once the view shows the change: a finish's `+`, or the add row. */
type FocusTarget = CardFinish | 'add';

/**
 * How many copies of a card a collection holds in each finish, and the one place to change
 * them (MtgEngine#636). One row per owned finish with a `− N +` stepper, then one add row
 * that offers only the finishes the printing comes in and the row does not hold yet. It only
 * reports presses: the host writes them, and hands the new counts back through `row`.
 */
@Component({
  selector: 'app-finish-counter',
  standalone: true,
  imports: [CommonModule, SelectMenuComponent, NeedsConnectionDirective],
  templateUrl: './finish-counter.component.html',
  styleUrls: ['./finish-counter.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  animations: [
    // A finish whose last copy went folds away into the add row. Reduced motion turns the
    // trigger off (`@.disabled`): Angular animations run on the Web Animations API, which the
    // global reduce-motion rule does not reach.
    trigger('collapse', [
      transition(':leave', [
        style({ height: '*', opacity: 1, overflow: 'hidden' }),
        animate(
          '200ms cubic-bezier(0.23, 1, 0.32, 1)',
          style({ height: 0, minHeight: 0, opacity: 0, paddingTop: 0, paddingBottom: 0 }),
        ),
      ]),
    ]),
  ],
})
export class FinishCounterComponent implements OnChanges, AfterViewChecked {
  /** The copies held, per finish; null when the collection holds none of this printing. */
  @Input() row: FinishCounts | null = null;
  /** The finishes the viewed printing comes in (MtgEngine#633); null offers all three. */
  @Input() finishes: readonly CardFinish[] | null = null;
  /** Finishes with a write in flight that the page cannot show yet: drawn busy and inert. */
  @Input() busy: readonly CardFinish[] = [];
  @Output() countChange = new EventEmitter<FinishChange>();

  private host: ElementRef<HTMLElement> = inject(ElementRef);
  private document = inject(DOCUMENT);

  owned: FinishInfo[] = [];
  addable: CardFinish[] = [];
  options: SelectMenuOption[] = [];
  /** The finish the add row's select names; it follows `addable` when that changes. */
  choice: CardFinish | null = null;
  private focusNext: FocusTarget | null = null;

  ngOnChanges(): void {
    const row = this.row ?? { quantity: 0, quantityFoil: 0, quantityEtched: 0 };
    this.owned = ownedFinishes(row).map(finishInfo);
    this.addable = addableFinishes(row, this.finishes ? { finishes: this.finishes } : null);
    this.options = this.addable.map((f) => ({ value: f, label: finishInfo(f).label }));
    if (!this.choice || !this.addable.includes(this.choice)) this.choice = this.addable[0] ?? null;
    // A row can go without a press here: the server refused a first copy, or an add it had
    // shown at once. Focus bound for that row, or still on it, goes to the add row instead of
    // falling to the page.
    const held = this.owned.map((o) => o.value);
    const focused = this.document.activeElement?.closest<HTMLElement>('.fc-row');
    const gone = (finish: string | undefined) =>
      !!finish && finish !== 'add' && !held.includes(finish as CardFinish);
    if (
      gone(this.focusNext ?? undefined) ||
      (focused && this.host.nativeElement.contains(focused) && gone(focused.dataset['finish']))
    )
      this.focusNext = 'add';
  }

  get reducedMotion(): boolean {
    return motionReduced(this.document);
  }

  count(finish: CardFinish): number {
    return this.row ? finishQuantity(this.row, finish) : 0;
  }

  isBusy(finish: CardFinish): boolean {
    return this.busy.includes(finish);
  }

  /** "Foil, 2 copies": what the count's live region says when it changes. */
  spoken(info: FinishInfo): string {
    const n = this.count(info.value);
    return `${info.label}, ${n} ${n === 1 ? 'copy' : 'copies'}`;
  }

  readonly info = finishInfo;

  /** "Add a foil copy" / "Remove an etched copy". */
  stepName(info: FinishInfo, verb: 'Add' | 'Remove'): string {
    return `${verb} ${/^[aeiou]/.test(info.short) ? 'an' : 'a'} ${info.short} copy`;
  }

  step(finish: CardFinish, delta: number): void {
    if (this.isBusy(finish)) return;
    // The last copy of a finish takes its row away: the add row is where focus can go.
    this.focusNext = delta < 0 && this.count(finish) + delta <= 0 ? 'add' : null;
    this.countChange.emit({ finish, delta });
  }

  pick(value: string): void {
    this.choice = value as CardFinish;
  }

  add(): void {
    const finish = this.choice;
    if (!finish) return;
    this.focusNext = finish;
    this.countChange.emit({ finish, delta: 1 });
  }

  trackFinish(_: number, info: FinishInfo): CardFinish {
    return info.value;
  }

  /** Moves focus once the row it belongs to is on screen and can take it. */
  ngAfterViewChecked(): void {
    if (!this.focusNext) return;
    const root = this.host.nativeElement;
    const target =
      this.focusNext === 'add'
        ? root.querySelector<HTMLElement>('.fc-add-row button:not(:disabled)')
        : root.querySelector<HTMLElement>(
            `.fc-row[data-finish="${this.focusNext}"] .fc-inc:not(:disabled)`,
          );
    if (!target) return;
    this.focusNext = null;
    target.focus();
  }
}
