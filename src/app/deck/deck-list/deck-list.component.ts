import { pickedImportFile } from '../../utils/collection-import';
import { importReview } from './deck-import';
import { DeckListService } from './deck-list.service';
import { SearchInputComponent } from '../../components/search-input/search-input.component';
import { SelectMenuComponent } from '../../components/select-menu/select-menu.component';
import {
  Component,
  inject,
  NgZone,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  ElementRef,
  Signal,
  ViewChild,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TileArtComponent } from '../../components/tile-art/tile-art.component';
import { DeckPriceComponent } from '../deck-price/deck-price.component';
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
import { Observable, Subject, filter, take } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { ActionsSubject } from '@ngrx/store';
import { sessionChanges } from '../../store/session-boundary';
import { toldRename } from '../../store/pending-save';
import { AppState } from '../../store';
import { DeckActions } from '../../store/deck/deck.actions';
import {
  selectDeckListAdvice,
  selectDeckListLoadFailed,
  selectDeckLoading,
  selectDeletingDeckIds,
} from '../../store/deck/deck.selectors';
import { LoadErrorComponent } from '../../components/load-error/load-error.component';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { DeckDto, ImportDeckResult } from '../../services/deck-api.service';
import { CoverPickerModalComponent } from '../../components/cover-picker-modal/cover-picker-modal.component';
import { ConfirmDialogComponent } from '../../components/confirm-dialog/confirm-dialog.component';
import { describeDeletion } from '../../components/confirm-dialog/describe-deletion';
import { focusListCreateButton } from '../../components/confirm-dialog/delete-focus';
import { NameClampToggleComponent } from '../../components/name-clamp-toggle/name-clamp-toggle.component';
import { focusTileMenuButton } from '../../components/tile-menu/tile-focus';
import { TileMenuComponent, TileMenuItem } from '../../components/tile-menu/tile-menu.component';
import { NameClampDirective } from '../../shared/name-clamp.directive';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { SaveStatusComponent } from '../../components/save-status/save-status.component';
import { ToastService } from '../../services/toast.service';
import { PendingSave } from '../../store/pending-save';
import { injectSaveAnswer } from '../../store/save-answer';
import { TabKeysDirective } from '../../shared/tab-keys.directive';
import { ScrollEdgesDirective } from '../../directives/scroll-edges.directive';
import { DeckFormatPickerComponent } from './deck-format-picker.component';

@Component({
  selector: 'app-deck-list',
  standalone: true,
  providers: [DeckListService],
  imports: [
    DeckPriceComponent,
    SearchInputComponent,
    SelectMenuComponent,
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
    ScrollEdgesDirective,
    DeckFormatPickerComponent,
    NameClampDirective,
    NameClampToggleComponent,
    LoadErrorComponent,
    NeedsConnectionDirective,
    SaveStatusComponent,
  ],
  templateUrl: './deck-list.component.html',
  styleUrls: ['./deck-list.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DeckListComponent implements OnInit, OnDestroy {
  readonly offline = inject(OfflineNoticeService).offline;
  readonly list = inject(DeckListService);
  loading$: Observable<boolean>;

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

  private destroy$ = new Subject<void>();

  private readonly toast = inject(ToastService);
  private readonly actions = inject(ActionsSubject);
  private readonly sendSave = injectSaveAnswer();
  readonly create = new PendingSave(this.sendSave, () => this.cdr.markForCheck());
  readonly rename = new PendingSave(this.sendSave, () => this.cdr.markForCheck());

  // ---- Import modal state --------------------------------
  showImportModal = false;
  importFile: File | null = null;
  review: ReturnType<typeof importReview> | null = null;
  importName = '';
  importText = '';
  fileError = '';
  importFormat: string | null = null;
  importState: 'idle' | 'loading' | 'done' | 'error' = 'idle';
  importResult: ImportDeckResult | null = null;
  importError = '';

  constructor(
    private store: Store<AppState>,
    private router: Router,
    private fb: FormBuilder,
    private cdr: ChangeDetectorRef,
    private host: ElementRef<HTMLElement>,
  ) {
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
    sessionChanges(this.actions)
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.create.forget();
        this.rename.forget();
        this.closeImportModal();
        this.resetImport();
      });

    this.list.foldersRead.pipe(takeUntil(this.destroy$)).subscribe(() => this.closeGoneStep());
    this.list.loadFolders();
  }

  ngOnDestroy(): void {
    this.fit.disconnect();
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** A tile keeps its element when the store hands back a new object for it, so focus stays on it. */
  trackById = (_: number, deck: DeckDto): string => deck.id;

  readonly collapsed = signal(false);
  private readonly zone = inject(NgZone);
  private readonly fit = new ResizeObserver(() => {
    const row = this.host.nativeElement.querySelector<HTMLElement>('.switch-row');
    if (!row) return;

    const compact =
      row.getBoundingClientRect().width > row.parentElement!.getBoundingClientRect().width;
    if (compact !== this.collapsed()) this.zone.run(() => this.collapsed.set(compact));
  });
  @ViewChild('switchRow') set switchRow(ref: ElementRef<HTMLElement> | undefined) {
    this.fit.disconnect();
    if (!ref) return;
    this.fit.observe(ref.nativeElement);
    this.fit.observe(ref.nativeElement.parentElement!);
  }

  folderPage: 'list' | 'new' | 'rename' | 'delete' | null = null;
  moving: DeckDto | null = null;
  folderDraft = '';
  private folderVersion = 0;

  openFolders(deck: DeckDto | null = null) {
    this.moving = deck;
    this.list.find.set('');
    this.folderStep('list');
  }

  /** The folder a rename or delete step was opened on: a re-read may move the selection. */
  private stepFolder = '';

  /** A rename or delete step cannot outlive its folder. Our own write settles itself. */
  private closeGoneStep() {
    if (this.folderPage !== 'rename' && this.folderPage !== 'delete') return;
    if (this.list.busy() || this.list.folders().some((f) => f.id === this.stepFolder)) return;
    this.folderStep('list');
    this.list.error.set('That folder no longer exists.');
    this.cdr.detectChanges();
    // The message is the window's last line, past the first view of a short one.
    this.host.nativeElement
      .querySelector('.folder-dialog .folder-error')
      ?.scrollIntoView({ block: 'nearest' });
  }

  folderStep(step: DeckListComponent['folderPage']) {
    this.folderVersion++;
    this.folderPage = step;
    if (step === 'rename' || step === 'delete') this.stepFolder = this.list.folder();
    this.list.error.set('');
    this.folderDraft = step === 'rename' ? this.list.selected()!.name : '';
    this.cdr.detectChanges();
    // Each return to the list builds it anew, scrolled to its top.
    if (step === 'list')
      this.host.nativeElement
        .querySelector('.folder-options [aria-current="true"]')
        ?.scrollIntoView({ block: 'nearest' });
    this.host.nativeElement
      .querySelector<HTMLElement>(
        step === 'new' || step === 'rename' ? '#folder-name' : '.folder-dialog .modal-close-btn',
      )
      ?.focus({ preventScroll: true });
  }

  private restoreFocus(id?: string, fallbackIndex?: number) {
    this.loading$
      .pipe(
        filter((loading) => !loading),
        take(1),
        takeUntil(this.destroy$),
      )
      .subscribe(() => {
        this.cdr.detectChanges();
        const host = this.host.nativeElement;
        const tile = id ? host.querySelector('[data-deck-id="' + CSS.escape(id) + '"]') : null;
        if (document.activeElement !== document.body && !tile?.contains(document.activeElement))
          return;
        let menu = tile?.querySelector<HTMLElement>('.menu-btn:not(:disabled)');
        if (!menu && fallbackIndex !== undefined) {
          const buttons = host.querySelectorAll<HTMLElement>('.deck-card .menu-btn:not(:disabled)');
          menu = buttons[Math.min(fallbackIndex, buttons.length - 1)];
        }
        (
          menu ?? host.querySelector<HTMLElement>('.deck-tools input, .empty-state .create-btn')
        )?.focus({ preventScroll: true });
      });
  }

  /** A response belongs to the dialog step that started it, even if the same step reopens. */
  private finishFolder(stayOpen = false) {
    const version = this.folderVersion;
    const moving = this.moving;
    const index = this.list.shown().findIndex((d) => d.id === moving?.id);
    return (retry = false) => {
      if (version !== this.folderVersion) {
        // Escape returned focus to a tile the pending move may now remove.
        if (!retry && moving && !this.folderPage) this.restoreFocus(moving.id, index);
        return;
      }
      if (retry || stayOpen) {
        this.list.find.set('');
        this.folderStep('list');
        return;
      }
      this.folderStep(null);
      this.restoreFocus(moving?.id, moving ? index : undefined);
    };
  }

  pickFolder(id: string) {
    if (this.list.busy() || (this.moving && this.offline())) return;
    if (this.moving) this.list.move(this.moving, id, this.finishFolder());
    else {
      this.list.choose(id);
      this.folderStep(null);
    }
  }

  submitFolder() {
    if (this.list.busy()) return;
    if (this.folderPage === 'delete') {
      this.list.deleteFolder(this.stepFolder, this.finishFolder());
    } else if (this.folderDraft.trim()) {
      this.list.saveFolder(
        this.folderDraft,
        this.folderPage === 'rename' ? this.stepFolder : '',
        this.moving,
        this.finishFolder(!this.moving),
      );
    }
  }

  clearFilters(search: boolean) {
    if (search) this.list.search('');
    else this.list.choose('');
    this.cdr.detectChanges();
    this.host.nativeElement
      .querySelector<HTMLElement>(search ? '.deck-tools input' : '.folder-trigger')
      ?.focus({ preventScroll: true });
  }

  /** While a save is unanswered the window reopens on it, so it is never written twice. */
  openCreateForm(): void {
    if (!this.create.busy) {
      // A failure nobody saw comes back with what was typed.
      if (!this.create.unseen) {
        this.createForm.reset({ name: '', format: null });
        this.create.reset();
      }
      this.create.unseen = false;
    }
    this.showCreateForm = true;
  }

  /** Stays while saving, but not for ever: a save that is never answered must not trap anyone. */
  closeCreateForm(): void {
    if (!this.create.busy || this.create.slow) this.closeWindow();
  }

  submitCreate(): void {
    if (this.createForm.invalid) return;
    const name = this.createForm.value.name.trim();
    const format = this.createForm.value.format ?? null;
    this.create.run(
      name,
      (ticket) =>
        DeckActions.createDeck({
          ...(this.list.folder() ? { folderId: this.list.folder() } : {}),
          name,
          coverUri: null,
          format,
          ticket,
        }),
      (gone) => {
        if (gone || !this.showCreateForm) this.toast.show(`Created “${name}”.`, 'success');
        else this.closeWindow();
      },
      false,
      (error) => {
        if (this.showCreateForm) return;
        this.create.unseen = true;
        this.toast.error(`“${name}” wasn’t created. ${error}`);
      },
    );
  }

  /**
   * The dialog hands focus back as it goes, but the opener is off while the connection is, and
   * still off when it returns with the answer: once drawn it is offered focus again, and the
   * page's heading takes it if the opener cannot.
   */
  private closeWindow(): void {
    this.showCreateForm = false;
    this.cdr.detectChanges();
    if (document.activeElement !== document.body) return;
    focusListCreateButton(this.host.nativeElement);
    if (document.activeElement === document.body)
      this.host.nativeElement.querySelector<HTMLElement>('.list-header h1')?.focus();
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
    this.menuItems = this.itemsFor(id);
    this.menuDeckId = this.menuDeckId === id ? null : id;
    this.cdr.markForCheck();
  }

  closeMenu(): void {
    this.menuDeckId = null;
    this.cdr.markForCheck();
  }

  private readonly baseItems: readonly TileMenuItem[] = [
    { id: 'rename', label: 'Rename', icon: 'bi-pencil' },
    { id: 'format', label: 'Set Format', icon: 'bi-grid' },
    { id: 'cover', label: 'Set Cover Image', icon: 'bi-image' },
    { id: 'duplicate', label: 'Duplicate', icon: 'bi-copy' },
    { id: 'folder', label: 'Move to folder', icon: 'bi-folder' },
    { id: 'delete', label: 'Delete', icon: 'bi-trash', danger: true },
  ];

  menuItems = this.baseItems;
  private itemsFor(id: string) {
    const items = [...this.baseItems];
    if (this.list.manual()) {
      const group = this.list.group(id);
      const i = group.findIndex((d) => d.id === id);
      if (i > 0) items.splice(-1, 0, { id: 'up', label: 'Move up', icon: 'bi-arrow-up' });
      if (i < group.length - 1)
        items.splice(-1, 0, { id: 'down', label: 'Move down', icon: 'bi-arrow-down' });
    }
    return items;
  }

  /** The tile menu has already given focus back to the trigger, so a dialog returns it there. */
  onMenuPick(id: string, deck: DeckDto): void {
    if (['duplicate', 'folder', 'up', 'down'].includes(id)) this.closeMenu();
    if (id === 'duplicate') this.list.duplicate(deck);
    else if (id === 'folder') this.openFolders(deck);
    else if (id === 'up' || id === 'down')
      this.list.reorder(deck, this.list.group(deck.id).indexOf(deck) + (id === 'up' ? -1 : 1), () =>
        this.restoreFocus(deck.id),
      );
    else if (id === 'rename') this.startRename(deck);
    else if (id === 'format') this.openFormatModal(deck);
    else if (id === 'cover') this.openCoverPicker(deck);
    else if (id === 'delete') this.requestDelete(deck);
  }

  // ---- Inline rename -------------------------------------

  startRename(deck: DeckDto): void {
    this.menuDeckId = null;
    if (this.rename.busy) {
      if (deck.id === this.renamingDeckId) return;
      if (!this.freeRename()) {
        this.toast.showOnce('Wait until the other name is saved.');
        return;
      }
    }
    this.rename.reset();
    this.renamingDeckId = deck.id;
    this.renameDraft = deck.name;
    // The field replaces the menu item that had focus; `autofocus` only works on page load.
    this.cdr.detectChanges();
    this.host.nativeElement.querySelector<HTMLElement>('.rename-input')?.focus();
  }

  /**
   * Saves the draft. The field stays, with what was typed, until the server accepts it
   * (MtgEngine#1091). Focus then goes back to the tile's menu button unless the user sent it to
   * another control. `left` is a save by blur, and `returnFocus` false a blur with a target.
   */
  commitRename(deck: DeckDto, returnFocus = true, left = false): void {
    if (this.renamingDeckId !== deck.id || this.rename.busy) return;
    const name = this.renameDraft.trim();
    if (!name || name === deck.name) {
      this.endRename(deck.id, returnFocus);
      return;
    }
    this.rename.run(
      name,
      (ticket) => DeckActions.updateDeckMeta({ id: deck.id, name, ticket }),
      (gone) => {
        if (gone) return;
        const here = document.activeElement;
        const field = this.host.nativeElement.querySelector('.rename-input');
        this.endRename(deck.id, returnFocus && (here === field || here === document.body));
      },
      left,
    );
  }

  /** Not while saving, until the save has gone unanswered for 5 seconds. */
  cancelRename(): void {
    // mutation-gate equivalent `true`: with no rename active, endRename(null) renders the list and finds no tile to focus, so nothing a user sees changes.
    if (this.renamingDeckId !== null && (!this.rename.busy || this.freeRename())) {
      this.endRename(this.renamingDeckId, true);
    }
  }

  private freeRename(): boolean {
    return this.rename.release(toldRename(this.toast, this.renameDraft.trim()));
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

  /** Keep the draft and any outstanding write when the window closes. */
  openImportModal(): void {
    this.showImportModal = true;
    this.cdr.markForCheck();
  }

  private resetImport() {
    this.importName = '';
    this.importText = '';
    this.importFormat = null;
    this.importFile = null;
    this.fileError = '';
    this.importError = '';
    this.importState = 'idle';
    this.importResult = null;
    this.review = null;
  }

  closeImportModal(): void {
    this.showImportModal = false;
    if (this.importState === 'done') this.resetImport();
    this.cdr.markForCheck();
  }

  pickImport(files: FileList | null): void {
    if (this.importState === 'loading' || this.importFile) return;
    const { file, error } = pickedImportFile(files, true);
    if (!file) return;
    this.fileError = error;
    this.importError = '';
    this.importState = 'idle';
    if (!error) this.importFile = file;
    this.focusImport(error ? '.choose-file' : '.remove-file');
  }

  dropImport(event: DragEvent): void {
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    this.pickImport(event.dataTransfer.files);
  }

  removeImportFile(): void {
    this.importFile = null;
    this.fileError = '';
    this.importError = '';
    this.importState = 'idle';
    this.focusImport('textarea');
  }

  submitImport(): void {
    if (
      this.importState === 'loading' ||
      this.importState === 'done' ||
      (!this.importFile && !this.importText.trim())
    )
      return;
    const name = this.importName.trim();
    this.importState = 'loading';
    this.fileError = '';
    this.importError = '';
    this.cdr.markForCheck();
    this.list.importDeck(
      {
        ...(name ? { name } : {}),
        ...(this.importFile ? { file: this.importFile } : { text: this.importText }),
        ...(this.importFormat ? { format: this.importFormat } : {}),
      },
      (result) => {
        if (!this.showImportModal) {
          this.toast.show('Imported “' + result.deck.name + '”.', 'success');
          this.resetImport();
          return;
        }
        this.importState = 'done';
        this.importResult = result;
        if (!result.issues?.length) {
          this.goToImportedDeck();
          return;
        }
        this.review = importReview(result);
        this.focusImport('.submit-btn');
      },
      (message) => {
        this.importState = 'error';
        this.importError = message;
        if (this.showImportModal) this.focusImport('.submit-btn');
        else this.toast.error(message);
      },
    );
  }

  /** The control that had focus may be gone. Keep the page still and show the new message. */
  private focusImport(selector: string) {
    this.cdr.detectChanges();
    const dialog = this.host.nativeElement.querySelector<HTMLElement>('.import-modal')!;
    dialog.querySelector('.modal-body')!.scrollTop = 0;
    dialog.querySelector<HTMLElement>(selector)!.focus({ preventScroll: true });
  }

  goToImportedDeck(): void {
    if (this.importResult) {
      const id = this.importResult.deck.id;
      this.closeImportModal();
      this.router.navigate(['/deck', id]);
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

  startDrag(deck: DeckDto, event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary) return;
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    this.list.message.set('');
    this.dragDeckId = deck.id;
    this.cdr.markForCheck();
  }

  drag(event: PointerEvent, drop = false) {
    if (
      !this.dragDeckId ||
      !(event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)
    )
      return;
    const tile = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-deck-id]');
    const rows = this.list.group(this.dragDeckId);
    const target = rows.find((d) => d.id === tile?.dataset['deckId'] && d.id !== this.dragDeckId);
    const targetId = target?.id ?? null;
    if (drop) {
      const deck = rows.find((d) => d.id === this.dragDeckId);
      this.endDrag();
      if (deck && target)
        this.list.reorder(deck, rows.indexOf(target), () => this.restoreFocus(deck.id));
      else if (deck && tile && tile.dataset['deckId'] !== deck.id)
        this.list.message.set(
          'Reorder decks within the same folder. Use Move to folder to change folders.',
        );
    } else if (this.dragOverDeckId !== targetId) {
      this.dragOverDeckId = targetId;
      this.cdr.markForCheck();
    }
  }

  endDrag() {
    this.dragDeckId = null;
    this.dragOverDeckId = null;
    this.cdr.markForCheck();
  }
}
