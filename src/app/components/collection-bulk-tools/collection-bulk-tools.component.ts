import { formatCount } from '../../utils/format-count';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  inject,
  Injector,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  Output,
  signal,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import { FinishInfo } from '../../models/card-finishes';
import {
  finishTake,
  isStaleSelection,
  MAX_BULK_ROWS,
  leftOutFinishes,
  seenCards,
  selectionWords,
  TOO_MANY_ROWS,
} from '../../utils/seen-cards';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { TabKeysDirective } from '../../shared/tab-keys.directive';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  BulkEditAction,
  CollectionMetadataApiService,
} from '../../services/collection-metadata-api.service';
import { CollectionUndoService } from '../../services/collection-undo.service';
import { storedAuth } from '../../services/auth-storage';
import { describeHttpError, neverReachedApi } from '../../utils/http-error.utils';
import { CollectionCardDto, CollectionCardsChangedDto } from '../../models/collection.models';
import { BinderChoices } from '../collection-filters/binder-choices';
import { BinderLocations } from '../../services/binder-locations';
import { StorageLocationsService } from '../../services/storage-locations.service';
import { LocationSelectComponent } from '../location-select/location-select.component';
import { ConfirmDialogComponent } from '../confirm-dialog/confirm-dialog.component';
import { SelectMenuComponent, SelectMenuOption } from '../select-menu/select-menu.component';
import { SuggestFieldComponent } from '../suggest-field/suggest-field.component';
import { SaveStatusComponent } from '../save-status/save-status.component';

/**
 * Where focus goes when the dialog closes: back to Edit…, or to Done once an edit emptied the
 * selection and disabled Edit…. Edit… comes first in the bar, so it wins while it is enabled.
 */
const RETURN_FOCUS = '.select-edit-btn:not(:disabled), .select-done';

interface Tab {
  id: BulkEditAction;
  label: string;
}
const TABS: readonly Tab[] = [
  { id: 'tag', label: 'Add tag' },
  { id: 'untag', label: 'Remove tag' },
  { id: 'condition', label: 'Set condition' },
  { id: 'location', label: 'Set location' },
];
const UNFILED_TABS = TABS.filter((t) => t.id !== 'location');
const asOptions = (tabs: readonly Tab[]) => tabs.map((t) => ({ value: t.id, label: t.label }));
const TAB_OPTIONS = asOptions(TABS);
const UNFILED_OPTIONS = asOptions(UNFILED_TABS);
const TAB_LABELS = new Map(TABS.map((t) => [t.id, t.label]));

/** "2 foil copies". */
function finishCopies(n: number, finish: FinishInfo): string {
  return `${formatCount(n)} ${finish.short} ${n === 1 ? 'copy' : 'copies'}`;
}

/**
 * What the banner says after a remove of one finish. An answer with no count is from an API that
 * ignored the finish and removed the whole rows, which `what` names.
 */
function removedFinish(copies: number | undefined, finish: FinishInfo, what: string): string {
  return copies === undefined
    ? `Removed ${what}, every finish`
    : `Removed ${finishCopies(copies, finish)}`;
}

@Component({
  selector: 'app-collection-bulk-tools',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    DialogFocusDirective,
    TabKeysDirective,
    LocationSelectComponent,
    ConfirmDialogComponent,
    SelectMenuComponent,
    SuggestFieldComponent,
    SaveStatusComponent,
  ],
  providers: [BinderChoices],
  hostDirectives: [ToBodyDirective],
  templateUrl: './collection-bulk-tools.component.html',
  styleUrls: ['./collection-bulk-tools.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionBulkToolsComponent implements OnChanges, OnDestroy {
  @Input() open = false;
  @Input({ required: true }) collectionId = '';
  @Input() selectedIds: ReadonlySet<string> = new Set();
  @Input() cards: CollectionCardDto[] = [];
  private shown: CollectionCardDto[] = [];
  /** Printings are merged: a card is every selected row of it, not each row (MtgEngine#1033). */
  @Input() merged = false;
  /** A filter may hide some of a selected card's rows, which this window leaves alone. */
  @Input() mayHideCopies = false;
  /** A filter besides Finish may hide printings, so copies of the shown finish with them. */
  @Input() otherFiltersHide = false;
  /** The Finish filter as the window opened, like the rows it counted. */
  private shownFinish = '';
  /** The filters that work on each finish of a row. */
  @Input() finishFilter = '';
  @Input() conditionFilter = '';
  @Input() tagFilter = '';
  @Output() readonly applied = new EventEmitter<void>();
  @Output() readonly closed = new EventEmitter<void>();
  /** The reader asked for the page to be read again after a refused remove. */
  @Output() readonly reload = new EventEmitter<void>();
  /** A remove was refused because the page is out of date: Reload takes the edits' place. */
  readonly stale = signal(false);
  /** Focus goes to Reload as it appears: the button that was pressed is gone. */
  @ViewChild('reloadButton') set reloadButton(button: ElementRef<HTMLButtonElement> | undefined) {
    button?.nativeElement.focus();
  }
  /** What an edit changed, to apply in place; null when the page must be fetched again. */
  @Output() readonly changed = new EventEmitter<CollectionCardsChangedDto | null>();
  readonly busy = signal(false);
  /** Whether the Remove confirm is open, and so which dialog Escape belongs to. */
  readonly confirmingRemove = signal(false);
  /** Which button is working, so only that one shows the spinner. */
  readonly working = signal<BulkEditAction | null>(null);
  readonly error = signal('');
  action: BulkEditAction = 'tag';
  readonly choices = inject(BinderChoices);
  private readonly undo = inject(CollectionUndoService);
  private readonly binder = inject(BinderLocations, { optional: true });
  /** The picker's list, read only to name a location: it needs the signed-in store. */
  private readonly injector = inject(Injector);
  /** A wishlist holds wanted cards, so it has no locations and no Set location tab (#119). */
  get tabs(): readonly Tab[] {
    return this.binder?.enabled() ? TABS : UNFILED_TABS;
  }
  readonly conditions: SelectMenuOption[] = [
    { value: 'NM', label: 'Near mint' },
    { value: 'LP', label: 'Lightly played' },
    { value: 'MP', label: 'Moderately played' },
    { value: 'HP', label: 'Heavily played' },
    { value: 'DMG', label: 'Damaged' },
    { value: '', label: 'Unspecified' },
  ];
  selectedTags: string[] = [];
  tagOptions: SelectMenuOption[] = [];
  /** The tabs' words need more than two rows, so the dropdown stands in their place. */
  readonly compact = signal(false);
  private chooserFocus = false;
  private first = true;
  private watcher?: ResizeObserver;
  private readonly zone = inject(NgZone);
  @ViewChild('panel') private panel?: ElementRef<HTMLElement>;
  @ViewChild('tablist') private tablist?: ElementRef<HTMLElement>;
  @ViewChild('form') private form?: ElementRef<HTMLElement>;
  @ViewChild('messages') private messages?: ElementRef<HTMLElement>;
  @ViewChild('actions') private actions?: ElementRef<HTMLElement>;
  @ViewChild('pair') private pair?: ElementRef<HTMLElement>;
  tag = '';
  condition = 'NM';
  /**
   * The location every selected row is filed in; null clears it. Undefined until the user picks
   * one, so the action cannot clear every row's location before anything was chosen.
   */
  locationId: string | null | undefined = undefined;
  readonly returnTo = RETURN_FOCUS;
  /** A deleted location cannot be filed into: the server would answer 404, so pick again. */
  locationRemoved(id: string) {
    if (this.locationId === id) this.locationId = undefined;
  }
  constructor(private api: CollectionMetadataApiService) {}
  ngOnChanges(changes: SimpleChanges) {
    if (!this.open) {
      if (changes['open']) this.choices.close();
      return;
    }
    if (changes['open']) {
      this.condition = 'NM';
      this.locationId = undefined;
      this.confirmingRemove.set(false);
      this.choose('tag');
      // The counts the reader saw: a re-read behind the dialog does not move them (#997).
      this.shown = this.cards;
      this.shownFinish = this.finishFilter;
    }
    // The parent updates selection in place. Rebuild from the visible rows on every opening.
    const tags = new Map<string, string>();
    for (const card of this.cards) {
      if (!this.selectedIds.has(card.id)) continue;
      for (const label of [
        ...(card.tags ?? []),
        ...Object.values(card.finishData ?? {}).flatMap((f) => f.tags ?? []),
      ]) {
        const key = label.toLowerCase();
        if (!tags.has(key)) tags.set(key, label);
      }
    }
    this.selectedTags = [...tags.values()].sort();
    this.tagOptions = this.selectedTags.map((value) => ({ value, label: value }));
  }

  choose(action: BulkEditAction) {
    this.tag = '';
    this.error.set('');
    this.stale.set(false);
    this.action = action;
    if (action === 'tag') this.choices.open(this.collectionId);
    else this.choices.close();
  }

  /** The same choices as the dropdown's rows, built once so the list is not rebuilt. */
  get tabOptions(): SelectMenuOption[] {
    return this.binder?.enabled() ? TAB_OPTIONS : UNFILED_OPTIONS;
  }

  get tabLabel(): string {
    return TAB_LABELS.get(this.action)!;
  }

  readonly tabId = (_: number, tab: Tab) => tab.id;

  chooseFrom(id: string) {
    if (id !== this.action) this.choose(id as BulkEditAction);
  }

  /** Whether the focus last sat on the tabs or their dropdown, which swap places. */
  @HostListener('focusin', ['$event.target'])
  onFocusIn(target: Element) {
    this.chooserFocus = !!target.closest('.bulk-chooser');
  }

  /**
   * The parts only a measure can settle (MtgEngine#1207): which form of the choice is shown,
   * the room the foot takes from a scroll into view, and a message growing the window
   * downward rather than lifting its top.
   */
  @ViewChild('body') set body(body: ElementRef<HTMLElement> | undefined) {
    this.watcher?.disconnect();
    this.watcher = undefined;
    if (!body) return;
    this.first = true;
    this.watcher = new ResizeObserver(() => this.zone.run(() => this.fit()));
    this.watcher.observe(body.nativeElement);
    // The body is drawn before its parts are looked up.
    queueMicrotask(() => {
      for (const part of [this.messages, this.actions, this.pair])
        if (part) this.watcher?.observe(part.nativeElement);
    });
  }

  @HostListener('window:resize')
  fit() {
    const panel = this.panel?.nativeElement;
    const tablist = this.tablist?.nativeElement;
    if (!panel || !tablist) return;
    const compact = !tablist.getClientRects().length;
    const swapped = compact !== this.compact();
    if (swapped) this.compact.set(compact);
    const strayed = this.first && !panel.contains(document.activeElement);
    this.first = false;
    if ((swapped && this.chooserFocus) || strayed)
      panel
        .querySelector<HTMLElement>(compact ? '.bulk-act button' : '#bulk-' + this.action)
        ?.focus({ preventScroll: true });

    const foot = this.actions!.nativeElement.offsetHeight || this.pair!.nativeElement.offsetHeight;
    this.form!.nativeElement.style.scrollPaddingBottom = foot + 'px';

    const message = this.messages!.nativeElement.offsetHeight;
    panel.style.marginTop = '';
    if (message && panel.offsetHeight + message < window.innerHeight * 0.88)
      panel.style.marginTop = message + 'px';
  }

  /**
   * Escape closes the dialog and is spent here, so the page under it keeps Select mode. While
   * the Remove confirm is up the key is the confirm's: it closes itself and leaves this open.
   */
  @HostListener('document:keydown.escape', ['$event'])
  onEscape(event: KeyboardEvent) {
    if (!this.open || this.confirmingRemove()) return;
    event.preventDefault();
    this.cancel();
  }

  cancel() {
    if (this.busy()) return;
    this.error.set('');
    this.closed.emit();
  }

  /** Tag actions need a tag and Set location a choice; form validity goes stale under OnPush. */
  get canApply(): boolean {
    if (!this.selectedIds.size || this.tooMany) return false;
    if (this.action === 'untag') return this.selectedTags.includes(this.tag);
    if (this.action === 'location') return this.locationId !== undefined;
    return this.action !== 'tag' || (this.tag.trim().length > 0 && this.tag.length <= 64);
  }

  /** Remove is not a mode: it needs only a selection the server accepts. */
  get canRemove(): boolean {
    return this.selectedIds.size > 0 && !this.tooMany;
  }

  /** More rows than one request takes. */
  get tooMany(): boolean {
    return this.selectedIds.size > MAX_BULK_ROWS;
  }
  readonly tooManyText = TOO_MANY_ROWS;

  /** The selected tiles: rows, or with printings merged the cards those rows are of. */
  get cardCount(): number {
    if (!this.merged) return this.selectedIds.size;
    const picked = this.shown.filter((row) => this.selectedIds.has(row.id));
    return new Set(picked.map((row) => row.oracleId)).size;
  }

  /** What Remove and its confirm call the selection, "Remove 3 copies of 1 card". */
  get removeLabel(): string {
    return 'Remove ' + this.selection;
  }

  private get selection(): string {
    return selectionWords(this.selectedIds, this.shown, this.merged);
  }

  /**
   * The count on a footer button, which shares its row with two others: "3 copies", as the
   * title above already names the cards.
   */
  private get buttonCount(): string {
    return this.selection.split(' of ')[0];
  }

  get removeButtonLabel(): string {
    const take = this.take;
    return 'Remove ' + (take ? finishCopies(take.copies, take.finish) : this.buttonCount);
  }

  /** Remove under a Finish filter takes that finish alone, merged or not (MtgEngine#1087). */
  private get take() {
    return finishTake(this.selectedIds, this.shown, this.shownFinish);
  }

  get removeHeading(): string {
    const take = this.take;
    return take ? `Remove ${finishCopies(take.copies, take.finish)}?` : this.removeLabel + '?';
  }

  /** The heading above it names the finish, so the confirm's button does not. */
  get confirmLabel(): string {
    const take = this.take;
    if (!take) return this.removeLabel;
    return `Remove ${formatCount(take.copies)} ${take.copies === 1 ? 'copy' : 'copies'}`;
  }

  get removeMessage(): string {
    const take = this.take;
    if (take) {
      const hidden = this.otherFiltersHide
        ? ` ${take.finish.label} copies hidden by other filters stay too.`
        : '';
      return `Only ${take.finish.label} copies are removed. Other finishes of these cards stay.${hidden} You can undo this for 5 seconds.`;
    }
    const out = this.leftOut;
    let gone = this.mayHideCopies
      ? 'Only the copies shown are removed. Copies hidden by filters stay.'
      : 'All copies of the selected cards will be removed from this collection.';
    if (out) {
      gone = `Every copy is removed, including ${out} copies your filters leave out.`;
      if (this.mayHideCopies) gone += ' Other printings hidden by filters stay.';
    }
    return `${gone} You can undo this for 5 seconds.`;
  }

  /** What Edit says about the copies a change reaches, or ''. */
  get editNote(): string {
    const out = this.leftOut;
    const hidden = this.mayHideCopies ? 'Copies hidden by filters are not changed.' : '';
    if (!out) return hidden;
    // Beside a Remove that takes one finish, "every copy" must say it is about edits (#1077).
    const reach = this.take
      ? `Tags, condition and location change on every copy, including the ${out} copies your filters leave out.`
      : `Every copy is changed, including ${out} copies your filters leave out.`;
    return hidden ? `${reach} Other printings hidden by filters are not changed.` : reach;
  }

  private get leftOut(): string {
    return leftOutFinishes(this.selectedIds, this.shown, {
      finish: this.finishFilter,
      condition: this.conditionFilter,
      tag: this.tagFilter,
    });
  }

  /** The submit button names the edit, and for a location how many cards it touches. */
  get actionLabel(): string {
    if (this.action === 'location')
      return `${this.locationId === null ? 'Clear' : 'Set'} location for ${this.buttonCount}`;
    return this.tabs.find((t) => t.id === this.action)!.label;
  }

  /** What the undo banner says the edit did. */
  private describe(action: BulkEditAction, n: string): string {
    switch (action) {
      case 'tag':
        return `Added tag “${this.tag}” to ${n}`;
      case 'untag':
        return `Removed tag “${this.tag}” from ${n}`;
      case 'condition':
        return `Set ${n} to ${this.condition || 'Unspecified'}`;
      case 'location': {
        if (!this.locationId) return `Cleared the location of ${n}`;
        const list = this.injector.get(StorageLocationsService).list();
        const place = list?.find((p) => p.id === this.locationId)?.name;
        return place ? `Filed ${n} in “${place}”` : `Filed ${n} in the chosen location`;
      }
      default:
        return `Removed ${n}`;
    }
  }

  apply() {
    // Enter in a field still submits while only Reload is offered.
    if (this.busy() || this.stale() || !this.canApply) return;
    this.submit(this.action);
  }

  /** Opens the confirm; nothing is sent until it is accepted. */
  askRemove() {
    if (this.busy() || !this.canRemove) return;
    this.confirmingRemove.set(true);
  }

  cancelRemove() {
    this.confirmingRemove.set(false);
  }

  confirmRemove() {
    this.confirmingRemove.set(false);
    if (this.busy() || !this.canRemove) return;
    this.submit('remove');
  }

  reloadPage() {
    this.reload.emit();
    this.closed.emit();
  }

  private submit(action: BulkEditAction) {
    this.working.set(action);
    this.busy.set(true);
    this.error.set('');
    this.stale.set(false);
    const ids = [...this.selectedIds];
    // Counted now: the rows may have left the page by the time the answer comes.
    const what = this.selection;
    const take = action === 'remove' ? this.take : null;
    // Read now: another account may be signed in by the time the answer comes.
    const owner = storedAuth('auth_username') ?? '';
    this.api
      .bulk(
        this.collectionId,
        ids,
        action,
        action === 'tag' || action === 'untag' ? this.tag : null,
        action === 'condition' ? this.condition || null : null,
        action === 'location' ? (this.locationId ?? null) : null,
        action === 'remove' ? seenCards(ids, this.shown) : undefined,
        ...(take ? ([take.finish.value] as const) : []),
      )
      .subscribe({
        next: (result) => {
          this.busy.set(false);
          this.working.set(null);
          // The page's one undo banner offers it (MtgEngine#441), as for a move.
          this.undo.show({
            token: result.undoToken,
            expires: Date.parse(result.expiresAt),
            collections: [this.collectionId],
            kind: action === 'remove' ? 'remove' : 'edit',
            owner,
            label: take
              ? removedFinish(result.copiesRemoved, take.finish, what)
              : this.describe(action, what),
            undoneLabel: 'Bulk edit undone.',
          });
          this.changed.emit(result.changes ?? null);
          this.applied.emit();
          this.closed.emit();
        },
        error: (e) => {
          this.busy.set(false);
          this.working.set(null);
          // No answer from the API says what to do; a reason it gave keeps its own words.
          this.error.set(
            e.status !== 504 && neverReachedApi(e)
              ? 'Not saved. Check your connection and try again.'
              : describeHttpError(e, 'Not saved. Try again in a moment.'),
          );
          this.stale.set(isStaleSelection(e));
          // No answer in time: it may have happened, so the page is read again.
          if (e.status === 504 || e.status === 0) this.changed.emit(null);
        },
      });
  }
  ngOnDestroy() {
    this.watcher?.disconnect();
    this.choices.close();
  }
}
