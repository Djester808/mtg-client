import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  inject,
  Injector,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  signal,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import { isStaleSelection, seenCards } from '../../utils/seen-cards';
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
import { describeHttpError } from '../../utils/http-error.utils';
import { CollectionCardDto, CollectionCardsChangedDto } from '../../models/collection.models';
import { BinderChoices } from '../collection-filters/binder-choices';
import { BinderLocations } from '../../services/binder-locations';
import { StorageLocationsService } from '../../services/storage-locations.service';
import { LocationSelectComponent } from '../location-select/location-select.component';
import { ConfirmDialogComponent } from '../confirm-dialog/confirm-dialog.component';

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
  /** The refusal sits above the fields, which may be scrolled on a short screen. */
  @ViewChild('alert') set alert(line: ElementRef<HTMLElement> | undefined) {
    line?.nativeElement.scrollIntoView({ block: 'nearest' });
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
  selectedTags: string[] = [];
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
  }

  choose(action: BulkEditAction) {
    this.tag = '';
    this.error.set('');
    this.stale.set(false);
    this.action = action;
    if (action === 'tag') this.choices.open(this.collectionId);
    else this.choices.close();
  }

  tabKey(event: KeyboardEvent, index: number) {
    const last = this.tabs.length - 1;
    const next: Record<string, number> = {
      Home: 0,
      End: last,
      ArrowLeft: index === 0 ? last : index - 1,
      ArrowRight: index === last ? 0 : index + 1,
    };
    const target = next[event.key];
    if (target === undefined) return;
    event.preventDefault();
    if (target === index) return;
    this.choose(this.tabs[target].id);
    const group = (event.currentTarget as HTMLElement).parentElement!;
    (group.children[target] as HTMLButtonElement).focus();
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
    if (!this.selectedIds.size || this.selectedIds.size > 500) return false;
    if (this.action === 'untag') return this.selectedTags.includes(this.tag);
    if (this.action === 'location') return this.locationId !== undefined;
    return this.action !== 'tag' || (this.tag.trim().length > 0 && this.tag.length <= 64);
  }

  /** Remove is not a mode: it needs only a selection the server accepts. */
  get canRemove(): boolean {
    return this.selectedIds.size > 0 && this.selectedIds.size <= 500;
  }

  /** What Remove and its confirm call the selection, "Remove 12 cards". */
  get removeLabel(): string {
    return 'Remove ' + cards(this.selectedIds.size);
  }

  /** The submit button names the edit, and for a location how many cards it touches. */
  get actionLabel(): string {
    if (this.action === 'location')
      return `${this.locationId === null ? 'Clear' : 'Set'} location for ${cards(this.selectedIds.size)}`;
    return this.tabs.find((t) => t.id === this.action)!.label;
  }

  /** What the undo banner says the edit did. */
  private describe(action: BulkEditAction, affected: number): string {
    const n = cards(affected);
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
    this.api
      .bulk(
        this.collectionId,
        ids,
        action,
        action === 'tag' || action === 'untag' ? this.tag : null,
        action === 'condition' ? this.condition || null : null,
        action === 'location' ? (this.locationId ?? null) : null,
        action === 'remove' ? seenCards(ids, this.shown) : undefined,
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
            owner: storedAuth('auth_username') ?? '',
            label: this.describe(action, result.affected),
            undoneLabel: 'Bulk edit undone.',
          });
          this.changed.emit(result.changes ?? null);
          this.applied.emit();
          this.closed.emit();
        },
        error: (e) => {
          this.busy.set(false);
          this.working.set(null);
          this.error.set(describeHttpError(e, 'The bulk edit could not be applied.'));
          this.stale.set(isStaleSelection(e));
        },
      });
  }
  ngOnDestroy() {
    this.choices.close();
  }
}

function cards(n: number): string {
  return `${n} ${n === 1 ? 'card' : 'cards'}`;
}
