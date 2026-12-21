import { CommonModule, DOCUMENT } from '@angular/common';
import {
  AfterViewChecked,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostBinding,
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
import { TileMenuComponent, TileMenuItem } from '../tile-menu/tile-menu.component';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { motionReduced } from '../../shared/reorder-motion.directive';

let nextMenuId = 0;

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
 *
 * `density="strip"` (MtgEngine#637) is the same counter on a tile's hover strip: the rows sit
 * tight, the finish name gives way to its glyph where the strip is narrow (it stays the
 * stepper's accessible name), and the add row is one `+` that opens the app's tile menu of the
 * finishes left to add.
 */
@Component({
  selector: 'app-finish-counter',
  standalone: true,
  imports: [CommonModule, SelectMenuComponent, NeedsConnectionDirective, TileMenuComponent],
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
  /** `strip`: a tile's hover strip (MtgEngine#637). `full`: a panel or a sheet. */
  @Input() density: 'full' | 'strip' = 'full';
  /** The card the counter counts, for the names of its buttons where many counters share a page. */
  @Input() subject = '';
  @Output() countChange = new EventEmitter<FinishChange>();

  @HostBinding('class.fc-strip') get strip(): boolean {
    return this.density === 'strip';
  }

  /** While the add menu is open: a hover strip stays up for it, though focus has left the tile. */
  @HostBinding('class.fc-menu-open') menuOpen = false;
  readonly menuId = `fc-menu-${++nextMenuId}`;
  /** The add menu's rows: the finishes left to add, each with its glyph's slot. */
  menuItems: TileMenuItem[] = [];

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
    this.menuItems = this.addable.map((f) => {
      const { label, glyph } = finishInfo(f);
      return { id: f, label, glyph: glyph ?? '' };
    });
    // Nothing left to add: the menu goes with its trigger.
    if (!this.addable.length) this.menuOpen = false;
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

  /** "Add a foil copy" / "Remove an etched copy", then " of <card>" when it has a subject. */
  stepName(info: FinishInfo, verb: 'Add' | 'Remove'): string {
    return `${verb} ${/^[aeiou]/.test(info.short) ? 'an' : 'a'} ${info.short} copy${this.of}`;
  }

  /** The strip's `+`: it adds a copy, in a finish its menu asks for. */
  get addName(): string {
    return `Add a copy${this.of}`;
  }

  private get of(): string {
    return this.subject ? ` of ${this.subject}` : '';
  }

  toggleMenu(): void {
    this.menuOpen = !this.menuOpen;
  }

  /** Escape, Tab or a press elsewhere: the menu has already handed focus back to `+`. */
  closeMenu(): void {
    this.menuOpen = false;
  }

  /** A finish picked in the strip's menu: added as the panel's Add button adds it. */
  pickFinish(id: string): void {
    this.menuOpen = false;
    this.choice = id as CardFinish;
    this.add();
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
