import { formatCount } from '../../utils/format-count';
import { CommonModule, DOCUMENT } from '@angular/common';
import {
  AfterViewChecked,
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  HostBinding,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { animate, style, transition, trigger } from '@angular/animations';
import { fromEvent, merge } from 'rxjs';
import {
  CARD_FINISHES,
  FinishCounts,
  FinishInfo,
  addableFinishes,
  finishInfo,
  finishQuantity,
  ownedFinishes,
  shortCount,
} from '../../models/card-finishes';
import { CardFinish } from '../../models/collection.models';
import { SelectMenuComponent, SelectMenuOption } from '../select-menu/select-menu.component';
import { TileMenuComponent, TileMenuItem } from '../tile-menu/tile-menu.component';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { motionReduced } from '../../shared/reorder-motion.directive';
import { LastFinishService } from './last-finish.service';

let nextMenuId = 0;

/** One press of a counter: `delta` copies of `finish` (+1 or −1). */
export interface FinishChange {
  finish: CardFinish;
  delta: number;
}

/** Where focus goes once the view shows the change: a finish's `+`, or the add row. */
type FocusTarget = CardFinish | 'add';

/** The bar's menu: its finishes, or the printings its last row opens. */
type BarMenu = 'finishes' | 'printings';

/** The id of the menu row that opens the printings; the other rows' ids are finishes. */
const PRINTING_ROW = 'printing';

/**
 * How many copies of a card a collection holds in each finish, and the one place to change
 * them (MtgEngine#636). One row per owned finish with a `− N +` stepper, then one add row
 * that offers only the finishes the printing comes in and the row does not hold yet. It only
 * reports presses: the host writes them, and hands the new counts back through `row`.
 *
 * `density="strip"` (MtgEngine#741) is the same counter as a tile's one-row bar. On the full
 * bar, − and + change the count of the finish shown in the middle. The middle opens a menu
 * of finishes and the printing. A narrow bar is one button that opens the same menu with
 * − and + beside each finish. The bar opens on the finish last used on the card if it is
 * held, else on the first held one. The host puts it in a `.card-bottom` on the card's tile.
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
export class FinishCounterComponent implements OnChanges, AfterViewInit, AfterViewChecked {
  /** The copies held, per finish; null when the collection holds none of this printing. */
  @Input() row: FinishCounts | null = null;
  /** The finishes the viewed printing comes in (MtgEngine#633); null offers all three. */
  @Input() finishes: readonly CardFinish[] | null = null;
  /** Finishes with a write in flight that the page cannot show yet: drawn busy and inert. */
  @Input() busy: readonly CardFinish[] = [];
  /** `strip`: a tile's one-row bar (MtgEngine#741). `full`: a panel or a sheet. */
  @Input() density: 'full' | 'strip' = 'full';
  /** The card the counter counts, for the names of its buttons where many counters share a page. */
  @Input() subject = '';
  /** Strip: the tile's own key, which the last finish used is remembered under. */
  @Input() card!: string;
  /** Strip: the printings the tile can show; one is named as text. */
  @Input() printings!: readonly SelectMenuOption[];
  /**
   * Strip: the printings did not load. A search result shows why, with its Try again; the
   * collection page shows no reason or button, and opening the menu again asks again.
   */
  @Input() printingsFailed = false;
  /** Strip: the lookup finished successfully, even if it found no printings. */
  @Input() printingsLoaded = false;
  /** Strip: the value of the printing the tile shows. */
  @Input() printing: string | null = null;
  /** Strip: an add was refused because no printing is chosen yet. */
  @Input() printingError = false;
  @Output() countChange = new EventEmitter<FinishChange>();
  /** Strip: the menu opened, so the host can load the card's printings. */
  @Output() menuOpened = new EventEmitter<void>();
  /** Strip: the value of the printing picked in the menu. */
  @Output() printingChange = new EventEmitter<string>();

  @HostBinding('class.fc-strip') get strip(): boolean {
    return this.density === 'strip';
  }

  /** While a menu is open: the tile keeps its bar up for it, though focus has left the tile. */
  @HostBinding('class.fc-menu-open') get menuOpen(): boolean {
    return this.menus.length > 0;
  }

  readonly menuId = `fc-menu-${++nextMenuId}`;
  /** The menu that is open, or none. A list, so one menu giving way to the other is a new one. */
  menus: BarMenu[] = [];
  finishItems!: TileMenuItem[];
  printingItems!: TileMenuItem[];
  /** The finish the bar shows and the menu marks as in use. */
  shown: FinishInfo = CARD_FINISHES[0];

  private host: ElementRef<HTMLElement> = inject(ElementRef);
  private document = inject(DOCUMENT);
  private cdr = inject(ChangeDetectorRef);
  private lastFinish = inject(LastFinishService);
  private destroyRef = inject(DestroyRef);

  owned: FinishInfo[] = [];
  addable: CardFinish[] = [];
  options: SelectMenuOption[] = [];
  /** The finish the add row's select names; it follows `addable` when that changes. */
  choice: CardFinish | null = null;
  private focusNext: FocusTarget | null = null;

  ngOnChanges(changes: SimpleChanges): void {
    const row = this.row ?? { quantity: 0, quantityFoil: 0, quantityEtched: 0 };
    this.owned = ownedFinishes(row).map(finishInfo);
    this.addable = addableFinishes(row, this.finishes ? { finishes: this.finishes } : null);
    if (this.strip) this.updateBar(changes);
    else this.updateRows();
  }

  private updateRows(): void {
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

  // ---- The tile's bar (MtgEngine#741) ----------------------------------------------------

  /** Copies of the finish shown, before the change being applied. */
  private shownCount = 0;
  /** The bar's − or + went off under focus: focus waits for `+`. */
  private focusPlus = false;
  private checkFocus = false;
  readonly offline = inject(OfflineNoticeService).offline;
  withSteps = false;
  displayCount = '';
  private tile: HTMLElement | null = null;

  private updateBar(changes: SimpleChanges): void {
    const lost = this.shownCount > 0 && !this.count(this.shown.value);
    const stays =
      !changes['card'] && (this.withSteps || (!lost && this.listed.includes(this.shown)));
    this.show(stays ? this.shown : this.opening());
    // A hidden step hands focus to the picker. A disabled one waits for +.
    const off = lost || !this.shownCount || this.isBusy(this.shown.value);
    if (this.host.nativeElement.querySelector('.fc-btn:focus')) {
      this.checkFocus = true;
      this.focusPlus = off;
    }
  }

  /** Every finish the menu lists: those the printing comes in, and any held besides. */
  private get listed(): FinishInfo[] {
    return CARD_FINISHES.filter(
      (f) =>
        this.addable.includes(f.value) ||
        this.owned.includes(f) ||
        (this.withSteps && this.finishItems.some((item) => item.id === f.value)),
    );
  }

  /** The finish the bar opens on: the last one used if held, else the first held one. */
  private opening(): FinishInfo {
    const choices = this.owned.length ? this.owned : this.listed;
    const last = this.lastFinish.get(this.card);
    return choices.find((f) => f.value === last) ?? choices[0] ?? this.shown;
  }

  private show(finish: FinishInfo): void {
    this.shown = finish;
    this.shownCount = this.count(finish.value);
    this.displayCount = shortCount(this.shownCount);
    const now = this.printings.find((p) => p.value === this.printing);
    this.finishItems = [
      ...this.listed.map((f) => ({
        id: f.value,
        label: f.label,
        glyph: f.glyph ?? '',
        value: formatCount(this.count(f.value)),
        name: this.spoken(f),
        checked: f === finish,
      })),
      this.printingRow(now),
    ];
    this.printingItems = this.printings.map((p) => ({
      id: p.value,
      label: p.label,
      title: p.title,
      setCode: p.iconCode,
      checked: p === now,
    }));
  }

  /** The menu's last row: the way to the printings, or plain text when there is no choice. */
  private printingRow(now: SelectMenuOption | undefined): TileMenuItem {
    const several = this.printings.length > 1;
    const none = this.printingsFailed
      ? "Didn't load"
      : this.printingsLoaded
        ? 'None found'
        : 'Loading…';
    const only = several ? 'Choose one' : (this.printings[0]?.label ?? none);
    const value = now?.label ?? only;
    return {
      id: PRINTING_ROW,
      label: 'Printing',
      value,
      name: `Printing: ${value}`,
      divider: true,
      opens: several,
      plain: !several,
    };
  }

  /** CSS chooses the form. Read its result only on open or when a step may lose focus. */
  private stepsHidden(): boolean {
    return getComputedStyle(this.host.nativeElement.querySelector('.fc-inc')!).display === 'none';
  }

  toggleMenu(): void {
    if (this.menuOpen) return this.closeMenu();
    this.withSteps = this.stepsHidden();
    this.menus = ['finishes'];
    this.menuOpened.emit();
    this.cdr.markForCheck();
  }

  /** On dismissal, go back to a held finish if a step took the last copy of the one shown. */
  closeMenu(): void {
    this.menus = [];
    this.withSteps = false;
    if (!this.shownCount && this.owned.length) this.show(this.opening());
    this.cdr.markForCheck();
  }

  /** A row of the menu: a finish to show, or the way to the printings. */
  pickItem(id: string): void {
    if (id === PRINTING_ROW) {
      this.menus = ['printings'];
      return;
    }
    this.closeMenu();
    this.lastFinish.set(this.card, id as CardFinish);
    this.show(finishInfo(id as CardFinish));
  }

  pickPrinting(value: string): void {
    this.closeMenu();
    this.printingChange.emit(value);
  }

  readonly trackMenu = (_: number, menu: BarMenu): BarMenu => menu;

  ngAfterViewInit(): void {
    this.tile = this.host.nativeElement.closest('.card-bottom')?.parentElement ?? null;
    if (!this.tile) return;
    merge(fromEvent(this.tile, 'mouseenter'), fromEvent(this.tile, 'focusin'))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((event) => this.raise(event));
  }

  /** The pointer or focus reaches the tile and its bar comes up, on a held finish again. */
  private raise(event: Event): void {
    // Focus coming from inside the tile, or a pointer over a tile that has it: still in use.
    const from =
      event.type === 'focusin'
        ? ((event as FocusEvent).relatedTarget as Node | null)
        : this.document.activeElement;
    if (!this.menuOpen && !this.tile!.contains(from)) this.show(this.opening());
    this.cdr.markForCheck();
  }

  // ---- Both densities --------------------------------------------------------------------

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
    return `${info.label}, ${formatCount(n)} ${n === 1 ? 'copy' : 'copies'}`;
  }

  readonly info = finishInfo;

  /** "Add a foil copy" / "Remove an etched copy", then " of <card>" when it has a subject. */
  stepName(info: FinishInfo, verb: 'Add' | 'Remove'): string {
    return `${verb} ${/^[aeiou]/.test(info.short) ? 'an' : 'a'} ${info.short} copy${this.of}`;
  }

  get of(): string {
    return this.subject ? ` of ${this.subject}` : '';
  }

  step(finish: CardFinish, delta: number): void {
    if (this.offline() || this.isBusy(finish) || (delta < 0 && !this.count(finish))) return;
    if (this.strip) {
      this.lastFinish.set(this.card, finish);
      if (this.withSteps) this.show(finishInfo(finish));
    }
    // The last copy of a finish takes its row away: the add row is where focus can go.
    else this.focusNext = this.count(finish) + delta <= 0 ? 'add' : null;
    this.countChange.emit({ finish, delta });
    this.cdr.markForCheck();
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

  /** Moves focus once the control it belongs to is on screen and can take it. */
  ngAfterViewChecked(): void {
    if (this.checkFocus || this.focusPlus) {
      this.checkFocus = false;
      const focused = this.document.activeElement;
      // The reader went elsewhere while the write was out: focus stays with them.
      if (focused !== this.document.body && !this.host.nativeElement.contains(focused))
        this.focusPlus = false;
      else if (this.stepsHidden()) {
        this.focusPlus = false;
        this.focusOn('.fc-pick');
      } else if (this.focusPlus && this.focusOn('.fc-inc:not(:disabled)')) this.focusPlus = false;
    }
    if (this.focusNext) {
      const target =
        this.focusNext === 'add'
          ? '.fc-add-row button:not(:disabled)'
          : `.fc-row[data-finish="${this.focusNext}"] .fc-inc:not(:disabled)`;
      if (this.focusOn(target)) this.focusNext = null;
    }
  }

  private focusOn(selector: string): boolean {
    const target = this.host.nativeElement.querySelector<HTMLElement>(selector);
    target?.focus();
    return !!target;
  }
}
