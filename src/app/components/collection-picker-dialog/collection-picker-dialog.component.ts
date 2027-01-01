import { TileArtComponent } from '../tile-art/tile-art.component';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  Output,
  SimpleChanges,
  OnChanges,
  ViewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { libraryLimits } from '../../models/library-limits';
import { CollectionDto } from '../../models/card.models';
import { CardFinish } from '../../models/collection.models';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { TabKeysDirective } from '../../shared/tab-keys.directive';
import { FinishPipe } from '../../pipes/finish.pipe';
import { SearchInputComponent } from '../search-input/search-input.component';

type CountKey = 'normal' | 'foil' | 'etched';

/** The counts in the order they are asked for, each with its finish and the copies held. */
const COUNTS = [
  { key: 'normal', finish: 'nonfoil', held: 'quantity' },
  { key: 'foil', finish: 'foil', held: 'quantityFoil' },
  { key: 'etched', finish: 'etched', held: 'quantityEtched' },
] as const;

interface CountRow {
  key: CountKey;
  finish: CardFinish;
  most: number;
}

/**
 * Picks a destination collection and confirms. Both transfers ask the same question —
 * "which collection?" — so merging (from the list) and moving a card (from a detail
 * page) share this dialog rather than each growing a copy of the markup and styles.
 *
 * Re-parented to <body> so the fixed overlay escapes the detail page's stacking
 * context, the same reason the card modal does it.
 */
@Component({
  selector: 'app-collection-picker-dialog',
  standalone: true,
  imports: [
    TileArtComponent,
    CommonModule,
    FormsModule,
    DialogFocusDirective,
    FinishPipe,
    TabKeysDirective,
    SearchInputComponent,
  ],
  templateUrl: './collection-picker-dialog.component.html',
  styleUrls: ['./collection-picker-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  hostDirectives: [ToBodyDirective],
})
export class CollectionPickerDialogComponent implements OnChanges {
  @Input() quantities: { quantity: number; quantityFoil: number; quantityEtched?: number } | null =
    null;
  @Input() allowCreate = false;
  @Input() error = '';
  @Input() busy = false;
  @Input() bulk = false;
  /** The transfer cannot run as it stands; `error` says why. */
  @Input() blocked = false;
  readonly limits = libraryLimits;
  newName = '';
  normal = 0;
  foil = 0;
  etched = 0;
  @Input() heading = 'Choose Collection';
  /** Sentence above the list explaining what will happen. */
  @Input() lead = '';
  @Input() targets: CollectionDto[] = [];
  @Input() confirmLabel = 'Confirm';
  /** When set, an opt-in checkbox is shown and its state rides on the confirm event. */
  @Input() checkboxLabel: string | null = null;
  @Input() emptyText = 'You need another collection first.';
  /** The transfer was refused because the page is out of date: Reload takes Confirm's place. */
  @Input() stale = false;
  @Output() readonly reload = new EventEmitter<void>();
  /** Focus goes to Reload as it appears: the button that was pressed is gone. */
  @ViewChild('reloadButton') set reloadButton(button: ElementRef<HTMLButtonElement> | undefined) {
    button?.nativeElement.focus();
  }

  @Output() confirmed = new EventEmitter<{
    targetId: string;
    checked: boolean;
    newName?: string;
    quantity?: number;
    quantityFoil?: number;
    quantityEtched?: number;
  }>();
  @Output() closed = new EventEmitter<void>();

  selectedId: string | null = null;
  checked = false;
  search = '';
  private static opened = 0;
  /** The dialog is named by its own title (aria-labelledby), unique per open dialog. */
  readonly titleId = 'picker-title-' + ++CollectionPickerDialogComponent.opened;

  /** Rows rendered at once. Past this the list stops being scannable and the search earns its place. */
  private static readonly VISIBLE_LIMIT = 8;
  /** Below this the list fits on screen and a search box is just another thing to read. */
  private static readonly SEARCH_THRESHOLD = 6;

  constructor(
    private cdr: ChangeDetectorRef,
    private host: ElementRef<HTMLElement>,
  ) {}
  ngOnChanges(changes: SimpleChanges): void {
    if (this.bulk && changes['targets']) this.onSearch(this.showSearch ? this.search : '');
    if (changes['quantities'] && this.quantities) {
      this.countErrors = {};
      this.normal = this.quantities.quantity;
      this.foil = this.quantities.quantityFoil;
      this.etched = this.quantities.quantityEtched ?? 0;
    }
  }

  get showSearch(): boolean {
    const threshold = this.bulk
      ? CollectionPickerDialogComponent.VISIBLE_LIMIT
      : CollectionPickerDialogComponent.SEARCH_THRESHOLD;
    return this.targets.length > threshold;
  }

  get actionLabel(): string {
    if (!this.bulk || !this.selectedId) return this.confirmLabel;
    return 'Move to ' + this.matches.find((t) => t.id === this.selectedId)?.name;
  }

  private matchMemo: {
    targets: CollectionDto[];
    search: string;
    value: CollectionDto[];
  } | null = null;

  /** Every target matching the search — the count behind the "showing x of y" hint. */
  private get matches(): CollectionDto[] {
    const m = this.matchMemo;
    if (m && m.targets === this.targets && m.search === this.search) return m.value;
    const q = this.search.trim().toLowerCase();
    const value = q ? this.targets.filter((t) => t.name.toLowerCase().includes(q)) : this.targets;
    this.matchMemo = { targets: this.targets, search: this.search, value };
    return value;
  }

  /** Bulk destinations must all be reachable by arrow keys, including those past eight. */
  get visibleTargets(): CollectionDto[] {
    if (this.bulk) return this.matches;
    return this.matches.slice(0, CollectionPickerDialogComponent.VISIBLE_LIMIT);
  }

  /** The radio that is the list's one Tab stop: the chosen row if it is listed, else the first. */
  get radioStop(): string | undefined {
    const rows = this.visibleTargets;
    return (rows.find((t) => t.id === this.selectedId) ?? rows[0])?.id;
  }

  get hiddenCount(): number {
    return Math.max(0, this.matches.length - CollectionPickerDialogComponent.VISIBLE_LIMIT);
  }

  get noMatches(): boolean {
    return this.targets.length > 0 && this.matches.length === 0;
  }

  onSearch(value: string): void {
    this.search = value;
    if (this.bulk && !this.matches.some((t) => t.id === this.selectedId)) this.selectedId = null;
    this.cdr.markForCheck();
  }

  select(id: string): void {
    this.selectedId = id;
    this.cdr.markForCheck();
  }

  get invalidNewName(): boolean {
    if (this.selectedId !== '__new__') return false;
    const name = this.newName.trim();
    return !this.allowCreate || !name || name.length > this.limits.name;
  }

  /** What each refused count needs; empty until Move is pressed and after a count changes. */
  countErrors: Partial<Record<CountKey, string>> = {};

  private rowMemo?: { held: CollectionPickerDialogComponent['quantities']; rows: CountRow[] };

  /** A field for each finish with a copy to move. */
  get countRows(): CountRow[] {
    const held = this.quantities;
    if (this.rowMemo?.held !== held)
      this.rowMemo = {
        held,
        rows: COUNTS.map((c) => ({
          key: c.key,
          finish: c.finish,
          most: held?.[c.held] ?? 0,
        })).filter((row) => row.most > 0),
      };
    // mutation-gate equivalent `this.rowMemo.rows`: the memo is set above, as quantities are never undefined.
    // mutation-gate equivalent `["Stryker was here"]`: no path reaches an unset memo.
    return this.rowMemo?.rows ?? [];
  }

  amount(key: CountKey): number {
    return this[key];
  }

  setAmount(key: CountKey, value: number): void {
    this[key] = value;
    this.countErrors = {};
  }

  trackByKey = (_: number, row: CountRow): CountKey => row.key;

  /** One sentence for each count that cannot be sent. With none to move, the first finish asks. */
  private refusedCounts(): Partial<Record<CountKey, string>> {
    const shown = this.countRows.map((row) => ({ ...row, value: this.amount(row.key) }));
    const ask = (least: number, most: number) =>
      least === most ? `Enter ${most}.` : `Enter ${least} to ${most}.`;
    const errors: Partial<Record<CountKey, string>> = {};
    for (const c of shown)
      if (!Number.isInteger(c.value) || c.value < 0 || c.value > c.most)
        errors[c.key] = ask(shown.length > 1 ? 0 : 1, c.most);
    const none = shown.every((c) => c.value === 0);
    if (none && shown[0]) errors[shown[0].key] = ask(1, shown[0].most);
    return errors;
  }

  confirm(): void {
    if (!this.selectedId || this.busy || this.invalidNewName) return;
    // mutation-gate equivalent `true`: with no quantities there are no rows, so nothing is refused.
    if (this.quantities) {
      this.countErrors = this.refusedCounts();
      const first = COUNTS.find((c) => this.countErrors[c.key])?.key;
      if (first) {
        this.cdr.markForCheck();
        this.host.nativeElement.querySelector<HTMLElement>(`[data-count=${first}]`)?.focus();
        return;
      }
    }
    // A card with no copy in any finish has no field to mark, and nothing to move.
    if (this.quantities && !this.normal && !this.foil && !this.etched) return;
    this.confirmed.emit({
      targetId: this.selectedId,
      checked: this.checked,
      ...(this.selectedId === '__new__' ? { newName: this.newName.trim() } : {}),
      ...(this.quantities
        ? { quantity: this.normal, quantityFoil: this.foil, quantityEtched: this.etched }
        : {}),
    });
  }

  trackById = (_: number, col: CollectionDto): string => col.id;

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closed.emit();
  }
}
