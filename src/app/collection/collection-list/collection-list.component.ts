import {
  Component,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  ElementRef,
  HostListener,
  Signal,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TileArtComponent } from '../../components/tile-art/tile-art.component';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { NoArtComponent } from '../../components/tile-art/no-art.component';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormGroup } from '@angular/forms';
import { libraryLimits, nameValidators } from '../../models/library-limits';
import { Router, RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import { Observable, Subject, take, takeUntil } from 'rxjs';
import { ActionsSubject } from '@ngrx/store';
import { sessionChanges } from '../../store/session-boundary';
import { toldRename } from '../../store/pending-save';
import { AppState } from '../../store';
import { CollectionActions } from '../../store/collection/collection.actions';
import {
  CollectionListView,
  selectCollectionListView,
  selectCollections,
  selectCollectionError,
  selectCollectionsLoading,
  selectDeletingCollectionIds,
} from '../../store/collection/collection.selectors';
import { CollectionDto } from '../../models/card.models';
import { CoverPickerModalComponent } from '../../components/cover-picker-modal/cover-picker-modal.component';
import { CollectionPickerDialogComponent } from '../../components/collection-picker-dialog/collection-picker-dialog.component';
import { ConfirmDialogComponent } from '../../components/confirm-dialog/confirm-dialog.component';
import { LoadErrorComponent } from '../../components/load-error/load-error.component';
import { describeDeletion } from '../../components/confirm-dialog/describe-deletion';
import { focusListCreateButton } from '../../components/confirm-dialog/delete-focus';
import { focusTileMenuButton } from '../../components/tile-menu/tile-focus';
import { TileMenuComponent, TileMenuItem } from '../../components/tile-menu/tile-menu.component';
import { flyCardGhost } from '../../shared/fly-card';
import { coverArt } from '../../utils/cover-art';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { SaveStatusComponent } from '../../components/save-status/save-status.component';
import { ToastService } from '../../services/toast.service';
import { PendingSave } from '../../store/pending-save';
import { injectSaveAnswer } from '../../store/save-answer';

@Component({
  selector: 'app-collection-list',
  standalone: true,
  imports: [
    CommonModule,
    TileArtComponent,
    NoArtComponent,
    FormsModule,
    ReactiveFormsModule,
    CoverPickerModalComponent,
    CollectionPickerDialogComponent,
    ConfirmDialogComponent,
    LoadErrorComponent,
    RouterLink,
    DialogFocusDirective,
    TileMenuComponent,
    NeedsConnectionDirective,
    SaveStatusComponent,
  ],
  templateUrl: './collection-list.component.html',
  styleUrls: ['./collection-list.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionListComponent implements OnInit, OnDestroy {
  collections$: Observable<CollectionDto[]>;
  readonly loadError$ = this.store.select(selectCollectionError);
  loading$: Observable<boolean>;
  /** Which of failed / loading / empty / grid is showing. */
  view$: Observable<CollectionListView>;
  /** Collections whose delete is in flight: their tiles are pending and cannot be opened. */
  readonly deleting: Signal<ReadonlySet<string>>;

  showCreateForm = false;
  readonly limits = libraryLimits;
  createForm: FormGroup;

  menuColId: string | null = null;
  renamingColId: string | null = null;
  renameDraft = '';

  coverPickerCol: CollectionDto | null = null;

  /** The collection waiting on the delete confirmation, or null when it is closed. */
  deleteTarget: CollectionDto | null = null;
  deleteMessage = '';

  /** The collection being merged away, or null when the merge dialog is closed. */
  mergeSource: CollectionDto | null = null;
  mergeTargetId: string | null = null;
  mergeDeleteSource = false;
  /** Target id whose tile is playing the landing bump. */
  mergedIntoId: string | null = null;
  private bumpTimer: ReturnType<typeof setTimeout> | null = null;

  private destroy$ = new Subject<void>();

  private readonly toast = inject(ToastService);
  private readonly actions = inject(ActionsSubject);
  private readonly sendSave = injectSaveAnswer();
  readonly create = new PendingSave(this.sendSave, () => this.cdr.markForCheck());
  readonly rename = new PendingSave(this.sendSave, () => this.cdr.markForCheck());

  constructor(
    private store: Store<AppState>,
    private router: Router,
    private fb: FormBuilder,
    private cdr: ChangeDetectorRef,
    private host: ElementRef<HTMLElement>,
  ) {
    this.collections$ = this.store.select(selectCollections);
    this.loading$ = this.store.select(selectCollectionsLoading);
    this.view$ = this.store.select(selectCollectionListView);
    this.deleting = this.store.selectSignal(selectDeletingCollectionIds);
    this.createForm = this.fb.group({
      name: ['', nameValidators],
      description: [''],
    });
  }

  private readonly notice = inject(OfflineNoticeService);

  ngOnInit(): void {
    this.notice.restored.pipe(takeUntil(this.destroy$)).subscribe(() => this.retry());
    // What the server refused was the old text: its sentence goes when a field changes.
    this.createForm.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.create.reset());
    sessionChanges(this.actions)
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.create.forget();
        // The focused field can still blur while the old page is being removed.
        this.renamingColId = null;
        this.rename.forget();
        this.cdr.markForCheck();
      });
    this.store.dispatch(CollectionActions.loadCollections());
  }

  /** The error panel's Try again. The panel stays up, busy, until the load settles. */
  retry(): void {
    this.store.dispatch(CollectionActions.loadCollections());
  }

  ngOnDestroy(): void {
    if (this.bumpTimer) clearTimeout(this.bumpTimer);
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Stable identity so the grid animates only the tiles that actually changed. */
  trackById = (_: number, col: CollectionDto): string => col.id;

  /** While a save is unanswered the window reopens on it, so it is never written twice. */
  openCreateForm(): void {
    if (!this.create.busy) {
      // A failure nobody saw comes back with what was typed.
      if (!this.create.unseen) {
        this.createForm.reset({ name: '', description: '' });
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
    const description = this.createForm.value.description?.trim() || null;
    this.create.run(
      name,
      (ticket) => CollectionActions.createCollection({ request: { name, description }, ticket }),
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

  // ---- Delete --------------------------------------------

  /**
   * Deleting a collection takes every card row with it (Undo can bring them back for a few
   * seconds), so the menu item only opens the confirmation. The tile menu has already given
   * focus back to its trigger, and the dialog returns focus to whatever was focused when it
   * opened.
   */
  requestDelete(col: CollectionDto): void {
    this.menuColId = null;
    this.deleteTarget = col;
    this.deleteMessage = describeDeletion('collection', col.cardCount);
    this.cdr.markForCheck();
  }

  confirmDelete(): void {
    const col = this.deleteTarget;
    if (!col) return;
    this.store.dispatch(CollectionActions.deleteCollection({ id: col.id, name: col.name }));
    this.deleteTarget = null;
    // Close the dialog now, so its focus return happens before ours.
    this.cdr.detectChanges();
    focusListCreateButton(this.host.nativeElement);
  }

  cancelDelete(): void {
    this.deleteTarget = null;
    this.cdr.markForCheck();
  }

  coverUri(col: CollectionDto): string | null {
    return col.coverUri ?? null;
  }

  goHome(): void {
    this.router.navigate(['/']);
  }

  // ---- 3-dot menu ----------------------------------------

  toggleMenu(event: Event, id: string): void {
    event.stopPropagation();
    this.menuColId = this.menuColId === id ? null : id;
    this.cdr.markForCheck();
  }

  closeMenu(): void {
    this.menuColId = null;
    this.cdr.markForCheck();
  }

  readonly menuItems: readonly TileMenuItem[] = [
    { id: 'rename', label: 'Rename', icon: 'bi-pencil' },
    { id: 'cover', label: 'Set Cover Image', icon: 'bi-image' },
    { id: 'merge', label: 'Merge Into…', icon: 'bi-box-arrow-in-right' },
    { id: 'delete', label: 'Delete', icon: 'bi-trash', danger: true },
  ];

  /** The tile menu has already given focus back to the trigger, so a dialog returns it there. */
  onMenuPick(id: string, col: CollectionDto): void {
    if (id === 'rename') this.startRename(col);
    else if (id === 'cover') this.openCoverPicker(col);
    else if (id === 'merge') this.openMerge(col);
    else if (id === 'delete') this.requestDelete(col);
  }

  // ---- Inline rename -------------------------------------

  /** The rename field is placed by the name's height, which a resize or a turned phone changes. */
  @HostListener('window:resize')
  onResize(): void {
    // The listener alone marks this view for another check.
  }

  startRename(col: CollectionDto): void {
    this.menuColId = null;
    if (this.rename.busy) {
      if (col.id === this.renamingColId) return;
      if (!this.freeRename()) {
        this.toast.showOnce('Wait until the other name is saved.');
        return;
      }
    }
    this.rename.reset();
    this.renamingColId = col.id;
    this.renameDraft = col.name;
    // The tile menu has already given focus back to its trigger, and `autofocus` only fires when
    // nothing holds focus, so the field has to be focused by hand once it exists.
    this.cdr.detectChanges();
    this.host.nativeElement.querySelector<HTMLElement>('.rename-input')?.focus();
  }

  /**
   * Saves the draft. The field stays, with what was typed, until the server accepts it
   * (MtgEngine#1091). Focus then goes back to the tile's menu button unless the user sent it to
   * another control. `left` is a save by blur, and `returnFocus` false a blur with a target.
   */
  commitRename(col: CollectionDto, returnFocus = true, left = false): void {
    if (this.renamingColId !== col.id || this.rename.busy) return;
    const name = this.renameDraft.trim();
    if (!name || name === col.name) {
      this.endRename(col.id, returnFocus);
      return;
    }
    this.rename.run(
      name,
      (ticket) =>
        CollectionActions.updateCollectionMeta({
          id: col.id,
          name,
          description: col.description ?? null,
          coverUri: col.coverUri ?? null,
          ticket,
        }),
      (gone) => {
        if (gone) return;
        const here = document.activeElement;
        const field = this.host.nativeElement.querySelector('.rename-input');
        this.endRename(col.id, returnFocus && (here === field || here === document.body));
      },
      left,
    );
  }

  /** Not while saving, until the save has gone unanswered for 5 seconds. */
  cancelRename(): void {
    // mutation-gate equivalent `true`: with no rename active, endRename(null) renders the list and finds no tile to focus, so nothing a user sees changes.
    if (this.renamingColId !== null && (!this.rename.busy || this.freeRename())) {
      this.endRename(this.renamingColId, true);
    }
  }

  private freeRename(): boolean {
    return this.rename.release(toldRename(this.toast, this.renameDraft.trim()));
  }

  private endRename(id: string, returnFocus: boolean): void {
    this.renamingColId = null;
    this.cdr.markForCheck();
    if (!returnFocus) return;
    // Render the list as the store now has it before looking for the tile: a rename can
    // move it, and the field it replaced was the focused element.
    this.cdr.detectChanges();
    focusTileMenuButton(this.host.nativeElement, 'data-col-id', id);
  }

  // ---- Merge ----------------------------------------------

  openMerge(col: CollectionDto): void {
    this.menuColId = null;
    this.mergeSource = col;
    this.mergeTargetId = null;
    this.mergeDeleteSource = false;
    this.cdr.markForCheck();
  }

  closeMerge(): void {
    this.mergeSource = null;
    this.mergeTargetId = null;
    this.cdr.markForCheck();
  }

  /** Everything except the collection being merged away — you cannot merge into itself. */
  mergeTargets(all: CollectionDto[] | null): CollectionDto[] {
    const sourceId = this.mergeSource?.id;
    return (all ?? []).filter((c) => c.id !== sourceId);
  }

  confirmMerge(choice: { targetId: string; checked: boolean }): void {
    const source = this.mergeSource;
    if (!source) return;

    this.collections$.pipe(take(1)).subscribe((all) => {
      const target = all.find((c) => c.id === choice.targetId);
      if (!target) return;

      // Capture both rects before the dialog closes and the grid reflows.
      const from = this.tileRect(source.id);
      const to = this.tileRect(target.id);

      this.store.dispatch(
        CollectionActions.mergeCollections({
          targetCollectionId: target.id,
          sourceCollectionId: source.id,
          deleteSource: choice.checked,
          targetName: target.name,
        }),
      );
      this.closeMerge();

      // The cover art flies from the source tile into the target, which then bumps —
      // the same flight-then-acknowledge pattern the deck board tabs use.
      const land = (): void => this.bumpTarget(target.id);
      if (!from || !to) {
        land();
        return;
      }
      void flyCardGhost({ from, to, imageUrl: coverArt(source.coverUri) }).then(land);
    });
  }

  private tileRect(collectionId: string): DOMRect | null {
    const el = this.host.nativeElement.querySelector(
      `.collection-card[data-col-id="${collectionId}"] .col-cover`,
    );
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    // A collapsed or off-screen tile keeps a degenerate rect; flying to it looks broken.
    return rect.width > 4 && rect.height > 4 ? rect : null;
  }

  private bumpTarget(id: string): void {
    // Null first so a repeat merge into the same collection retriggers the animation.
    this.mergedIntoId = null;
    this.cdr.markForCheck();
    if (this.bumpTimer) clearTimeout(this.bumpTimer);
    setTimeout(() => {
      this.mergedIntoId = id;
      this.cdr.markForCheck();
      // Outlast the 450ms CSS animation so it always finishes.
      this.bumpTimer = setTimeout(() => {
        this.mergedIntoId = null;
        this.cdr.markForCheck();
      }, 500);
    });
  }

  // ---- Cover picker ---------------------------------------

  openCoverPicker(col: CollectionDto): void {
    this.menuColId = null;
    this.coverPickerCol = col;
    this.cdr.markForCheck();
  }

  closeCoverPicker(): void {
    this.coverPickerCol = null;
    this.cdr.markForCheck();
  }

  onCoverSelected(col: CollectionDto, uri: string | null): void {
    this.store.dispatch(
      CollectionActions.updateCollectionMeta({
        id: col.id,
        name: col.name,
        description: col.description ?? null,
        coverUri: uri,
      }),
    );
    this.closeCoverPicker();
  }
}
