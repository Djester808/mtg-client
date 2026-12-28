import {
  Component,
  inject,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  ElementRef,
  Signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TileArtComponent } from '../../components/tile-art/tile-art.component';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import {
  FormsModule,
  ReactiveFormsModule,
  FormBuilder,
  FormGroup,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import { Observable, Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { AppState } from '../../store';
import { DeckActions } from '../../store/deck/deck.actions';
import {
  selectDeckListAdvice,
  selectDeckListLoadFailed,
  selectDecks,
  selectDeckLoading,
  selectDeletingDeckIds,
} from '../../store/deck/deck.selectors';
import { LoadErrorComponent } from '../../components/load-error/load-error.component';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { DeckApiService, DeckDto, ImportDeckResult } from '../../services/deck-api.service';
import { CoverPickerModalComponent } from '../../components/cover-picker-modal/cover-picker-modal.component';
import { ConfirmDialogComponent } from '../../components/confirm-dialog/confirm-dialog.component';
import { describeDeletion } from '../../components/confirm-dialog/describe-deletion';
import { focusListCreateButton } from '../../components/confirm-dialog/delete-focus';
import { NameClampToggleComponent } from '../../components/name-clamp-toggle/name-clamp-toggle.component';
import { focusTileMenuButton } from '../../components/tile-menu/tile-focus';
import { TileMenuComponent, TileMenuItem } from '../../components/tile-menu/tile-menu.component';
import { NameClampDirective } from '../../shared/name-clamp.directive';
import { describeHttpError } from '../../utils/http-error.utils';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { TabKeysDirective } from '../../shared/tab-keys.directive';
import { DeckFormatPickerComponent } from './deck-format-picker.component';

@Component({
  selector: 'app-deck-list',
  standalone: true,
  imports: [
    CommonModule,
    TileArtComponent,
    FormsModule,
    ReactiveFormsModule,
    RouterLink,
    CoverPickerModalComponent,
    ConfirmDialogComponent,
    DialogFocusDirective,
    TileMenuComponent,
    TabKeysDirective,
    DeckFormatPickerComponent,
    NameClampDirective,
    NameClampToggleComponent,
    LoadErrorComponent,
    NeedsConnectionDirective,
  ],
  templateUrl: './deck-list.component.html',
  styleUrls: ['./deck-list.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DeckListComponent implements OnInit, OnDestroy {
  readonly offline = inject(OfflineNoticeService).offline;
  decks$: Observable<DeckDto[]>;
  loading$: Observable<boolean>;

  sortedDecks: DeckDto[] = [];
  /** Decks whose delete is in flight: their tiles are pending and cannot be opened. */
  readonly deleting: Signal<ReadonlySet<string>>;
  /** The list did not load and none is on screen: the error panel, not "No decks yet". */
  readonly listAdvice: Signal<string | undefined>;
  readonly listLoadFailed: Signal<boolean>;

  showCreateForm = false;
  createForm: FormGroup;

  showFormatModal = false;
  formatModalDeck: DeckDto | null = null;
  formatDraft: string | null = null;

  menuDeckId: string | null = null;
  renamingDeckId: string | null = null;
  renameDraft = '';

  coverPickerDeck: DeckDto | null = null;

  /** The deck waiting on the delete confirmation, or null when it is closed. */
  deleteTarget: DeckDto | null = null;
  deleteMessage = '';

  dragDeckId: string | null = null;
  dragOverDeckId: string | null = null;

  private readonly ORDER_KEY = 'deck-list-order';
  private destroy$ = new Subject<void>();

  // ---- Import modal state --------------------------------
  showImportModal = false;
  importTab: 'text' | 'url' = 'text';
  importName = '';
  importText = '';
  importUrl = '';
  importFormat: string | null = null;
  importState: 'idle' | 'loading' | 'done' | 'error' = 'idle';
  importResult: ImportDeckResult | null = null;
  importError = '';

  constructor(
    private store: Store<AppState>,
    private router: Router,
    private fb: FormBuilder,
    private cdr: ChangeDetectorRef,
    private deckApi: DeckApiService,
    private host: ElementRef<HTMLElement>,
  ) {
    this.decks$ = this.store.select(selectDecks);
    this.loading$ = this.store.select(selectDeckLoading);
    this.deleting = this.store.selectSignal(selectDeletingDeckIds);
    this.listAdvice = this.store.selectSignal(selectDeckListAdvice);
    this.listLoadFailed = this.store.selectSignal(selectDeckListLoadFailed);
    this.createForm = this.fb.group({
      name: ['', [Validators.required, Validators.maxLength(256)]],
      format: [null as string | null],
    });
  }

  /** The error panel's Try again. The panel stays up, busy, until the load settles. */
  retry(): void {
    this.store.dispatch(DeckActions.loadDecks());
  }

  ngOnInit(): void {
    this.store.dispatch(DeckActions.loadDecks());

    this.store
      .select(selectDecks)
      .pipe(takeUntil(this.destroy$))
      .subscribe((decks) => {
        this.applySavedOrder(decks);
        this.cdr.markForCheck();
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** A tile keeps its element when the store hands back a new object for it, so focus stays on it. */
  trackById = (_: number, deck: DeckDto): string => deck.id;

  private applySavedOrder(decks: DeckDto[]): void {
    const saved = localStorage.getItem(this.ORDER_KEY);
    if (!saved) {
      this.sortedDecks = [...decks];
      return;
    }
    let order: string[];
    try {
      const parsed: unknown = JSON.parse(saved);
      order = Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
    } catch {
      order = [];
    }
    const byId = new Map(decks.map((d) => [d.id, d]));
    const sorted = order.filter((id) => byId.has(id)).map((id) => byId.get(id)!);
    const inOrder = new Set(order);
    for (const d of decks) if (!inOrder.has(d.id)) sorted.push(d);
    this.sortedDecks = sorted;
  }

  private saveDeckOrder(): void {
    localStorage.setItem(this.ORDER_KEY, JSON.stringify(this.sortedDecks.map((d) => d.id)));
  }

  openCreateForm(): void {
    this.createForm.reset({ name: '', format: null });
    this.showCreateForm = true;
  }

  closeCreateForm(): void {
    this.showCreateForm = false;
  }

  submitCreate(): void {
    if (this.createForm.invalid) return;
    const { name, format } = this.createForm.value;
    this.store.dispatch(
      DeckActions.createDeck({ name: name.trim(), coverUri: null, format: format ?? null }),
    );
    this.showCreateForm = false;
  }

  // ---- Format modal --------------------------------------

  openFormatModal(deck: DeckDto): void {
    this.menuDeckId = null;
    this.formatModalDeck = deck;
    this.formatDraft = deck.format ?? null;
    this.showFormatModal = true;
    this.cdr.markForCheck();
  }

  closeFormatModal(): void {
    this.showFormatModal = false;
    this.formatModalDeck = null;
    this.cdr.markForCheck();
  }

  submitFormat(): void {
    const deck = this.formatModalDeck;
    if (!deck) return;
    this.store.dispatch(DeckActions.updateDeckMeta({ id: deck.id, format: this.formatDraft }));
    this.closeFormatModal();
  }

  // ---- Delete --------------------------------------------

  /**
   * Deleting a deck takes a published deck's forum post and every comment on it along (Undo
   * brings all of it back for a few seconds), so the menu item only opens the confirmation. The tile
   * menu has already given focus back to its trigger, and the dialog returns focus to whatever was
   * focused when it opened.
   */
  requestDelete(deck: DeckDto): void {
    this.menuDeckId = null;
    this.deleteTarget = deck;
    this.deleteMessage = describeDeletion(
      'deck',
      deck.cardCount + (deck.sideboardCount ?? 0) + (deck.maybeboardCount ?? 0),
      deck.isPublished ? 'its forum post and every comment on it' : undefined,
    );
    this.cdr.markForCheck();
  }

  confirmDelete(): void {
    const deck = this.deleteTarget;
    if (!deck) return;
    this.store.dispatch(DeckActions.deleteDeck({ id: deck.id, name: deck.name }));
    this.deleteTarget = null;
    // Close the dialog now, so its focus return happens before ours.
    this.cdr.detectChanges();
    focusListCreateButton(this.host.nativeElement);
  }

  cancelDelete(): void {
    this.deleteTarget = null;
    this.cdr.markForCheck();
  }

  coverUri(deck: DeckDto): string | null {
    return deck.coverUri ?? null;
  }

  goHome(): void {
    this.router.navigate(['/']);
  }

  // ---- 3-dot menu ----------------------------------------

  toggleMenu(event: Event, id: string): void {
    event.stopPropagation();
    this.menuDeckId = this.menuDeckId === id ? null : id;
    this.cdr.markForCheck();
  }

  closeMenu(): void {
    this.menuDeckId = null;
    this.cdr.markForCheck();
  }

  readonly menuItems: readonly TileMenuItem[] = [
    { id: 'rename', label: 'Rename', icon: 'bi-pencil' },
    { id: 'format', label: 'Set Format', icon: 'bi-grid' },
    { id: 'cover', label: 'Set Cover Image', icon: 'bi-image' },
    { id: 'delete', label: 'Delete', icon: 'bi-trash', danger: true },
  ];

  /** The tile menu has already given focus back to the trigger, so a dialog returns it there. */
  onMenuPick(id: string, deck: DeckDto): void {
    if (id === 'rename') this.startRename(deck);
    else if (id === 'format') this.openFormatModal(deck);
    else if (id === 'cover') this.openCoverPicker(deck);
    else if (id === 'delete') this.requestDelete(deck);
  }

  // ---- Inline rename -------------------------------------

  startRename(deck: DeckDto): void {
    this.menuDeckId = null;
    this.renamingDeckId = deck.id;
    this.renameDraft = deck.name;
    // The field replaces the menu item that had focus; `autofocus` only works on page load.
    this.cdr.detectChanges();
    this.host.nativeElement.querySelector<HTMLElement>('.rename-input')?.focus();
  }

  /**
   * Saves the draft. Focus goes back to the tile's menu button unless the user sent it to
   * another control (`returnFocus` false, a blur with a target). Enter and Escape move focus
   * and the field's blur then calls this again: once the rename has ended, that call must not
   * save (or save twice).
   */
  commitRename(deck: DeckDto, returnFocus = true): void {
    if (this.renamingDeckId !== deck.id) return;
    const name = this.renameDraft.trim();
    if (name && name !== deck.name) {
      this.store.dispatch(DeckActions.updateDeckMeta({ id: deck.id, name }));
    }
    this.endRename(deck.id, returnFocus);
  }

  cancelRename(): void {
    // mutation-gate equivalent `true`: with no rename active, endRename(null) renders the list and finds no tile to focus, so nothing a user sees changes.
    if (this.renamingDeckId !== null) this.endRename(this.renamingDeckId, true);
  }

  private endRename(id: string, returnFocus: boolean): void {
    this.renamingDeckId = null;
    this.cdr.markForCheck();
    if (!returnFocus) return;
    // Render the list as the store now has it before looking for the tile: the field it
    // replaced was the focused element.
    this.cdr.detectChanges();
    focusTileMenuButton(this.host.nativeElement, 'data-deck-id', id);
  }

  // ---- Import deck ----------------------------------------

  openImportModal(): void {
    this.importName = '';
    this.importText = '';
    this.importUrl = '';
    this.importFormat = null;
    this.importTab = 'text';
    this.importState = 'idle';
    this.importResult = null;
    this.importError = '';
    this.showImportModal = true;
    this.cdr.markForCheck();
  }

  closeImportModal(): void {
    this.showImportModal = false;
    this.cdr.markForCheck();
  }

  submitImport(): void {
    const hasText = this.importTab === 'text' && this.importText.trim().length > 0;
    const hasUrl = this.importTab === 'url' && this.importUrl.trim().length > 0;
    if (!hasText && !hasUrl) return;

    this.importState = 'loading';
    this.cdr.markForCheck();

    this.deckApi
      .importDeck({
        name: this.importName.trim() || 'Imported Deck',
        text: this.importTab === 'text' ? this.importText : undefined,
        url: this.importTab === 'url' ? this.importUrl.trim() : undefined,
        format: this.importFormat,
      })
      // The result renders into this view (detectChanges), which must still exist.
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (result) => {
          this.importResult = result;
          this.store.dispatch(DeckActions.loadDecks());
          this.showImportStep('done', '[data-import-outcome-focus]');
        },
        error: (err) => {
          this.importError = describeHttpError(err, 'Import failed.');
          this.showImportStep('error', '[data-import-outcome-focus]');
        },
      });
  }

  /** From the error back to the form, at the field that holds the list or link. */
  backToImportForm(): void {
    this.showImportStep('idle', '.import-textarea, .import-modal input[type=url]');
  }

  /**
   * Swaps the import dialog's body. The control that had focus goes with the old body, so
   * focus moves to `focusSelector` in the new one rather than dropping out of the dialog.
   */
  private showImportStep(state: 'idle' | 'done' | 'error', focusSelector: string): void {
    this.importState = state;
    this.cdr.detectChanges();
    this.host.nativeElement
      .querySelector<HTMLElement>(`.import-modal :is(${focusSelector})`)
      ?.focus();
  }

  goToImportedDeck(): void {
    if (this.importResult) {
      this.closeImportModal();
      this.router.navigate(['/deck', this.importResult.deck.id]);
    }
  }

  // ---- Cover picker ---------------------------------------

  openCoverPicker(deck: DeckDto): void {
    this.menuDeckId = null;
    this.coverPickerDeck = deck;
    this.cdr.markForCheck();
  }

  closeCoverPicker(): void {
    this.coverPickerDeck = null;
    this.cdr.markForCheck();
  }

  onCoverSelected(deck: DeckDto, uri: string | null): void {
    this.store.dispatch(DeckActions.updateDeckMeta({ id: deck.id, coverUri: uri }));
    this.closeCoverPicker();
  }

  // ---- Drag reorder ---------------------------------------

  onDeckDragStart(deck: DeckDto, e: DragEvent): void {
    this.dragDeckId = deck.id;
    e.dataTransfer!.effectAllowed = 'move';
    e.dataTransfer!.setData('text/plain', deck.id);
    this.cdr.markForCheck();
  }

  onDeckDragOver(deck: DeckDto, e: DragEvent): void {
    if (!this.dragDeckId || this.dragDeckId === deck.id) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = 'move';
    if (this.dragOverDeckId !== deck.id) {
      this.dragOverDeckId = deck.id;
      this.cdr.markForCheck();
    }
  }

  onDeckDrop(deck: DeckDto, e: DragEvent): void {
    e.preventDefault();
    if (!this.dragDeckId || this.dragDeckId === deck.id) return;
    const fromIdx = this.sortedDecks.findIndex((d) => d.id === this.dragDeckId);
    const toIdx = this.sortedDecks.findIndex((d) => d.id === deck.id);
    if (fromIdx < 0 || toIdx < 0) return;
    const updated = [...this.sortedDecks];
    const [removed] = updated.splice(fromIdx, 1);
    updated.splice(toIdx, 0, removed);
    this.sortedDecks = updated;
    this.saveDeckOrder();
    this.dragDeckId = null;
    this.dragOverDeckId = null;
    this.cdr.markForCheck();
  }

  onDeckDragEnd(): void {
    this.dragDeckId = null;
    this.dragOverDeckId = null;
    this.cdr.markForCheck();
  }
}
