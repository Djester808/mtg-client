import { formatCount } from '../../utils/format-count';
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  afterNextRender,
  computed,
  inject,
  Injector,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  LOCATION_CAP,
  StorageLocation,
  StorageLocationsService,
} from '../../services/storage-locations.service';
import { ConfirmDialogComponent } from '../confirm-dialog/confirm-dialog.component';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { LoadErrorComponent } from '../load-error/load-error.component';
import { SearchInputComponent } from '../search-input/search-input.component';
import { describeHttpError } from '../../utils/http-error.utils';

/** A delete the user is being asked about, with the cards it would take the location from. */
interface PendingDelete extends StorageLocation {
  cards: number;
}

/** What the delete confirm says will happen to the cards in the location. */
export function deleteMessage(cards: number): string {
  if (cards === 0) return 'No cards are in this location. This can’t be undone.';
  return `${formatCount(cards)} ${cards === 1 ? 'card' : 'cards'} will have no location. This can’t be undone.`;
}

/**
 * Rename and delete the signed-in user's storage locations (MtgEngine#440). Opened from the
 * Location field's "Manage locations…" link and from the 200-location cap message. A rename is
 * inline; a delete first reads how many cards lose the location, then asks.
 */
@Component({
  selector: 'app-location-manager',
  standalone: true,
  imports: [
    CommonModule,
    ConfirmDialogComponent,
    DialogFocusDirective,
    NeedsConnectionDirective,
    LoadErrorComponent,
    SearchInputComponent,
  ],
  hostDirectives: [ToBodyDirective],
  templateUrl: './location-manager.component.html',
  styleUrls: ['./location-manager.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LocationManagerComponent implements OnInit {
  readonly locations = inject(StorageLocationsService);
  private readonly destroy = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  /**
   * Where focus goes when the sheet closes, as a selector. A delete refetches the page, which
   * can rebuild the control that opened the sheet, so the element focused at open may be gone.
   */
  @Input() returnFocusTo: string | null = null;
  @Output() readonly closed = new EventEmitter<void>();

  readonly cap = LOCATION_CAP;
  readonly query = signal('');
  /** The location being renamed, and the name typed so far. */
  readonly editing = signal<StorageLocation | null>(null);
  // mutation-gate equivalent `"Stryker was here!"`: shown only in a rename, and startEdit clears it
  readonly problem = signal('');
  /** The id whose rename, count or delete is on its way. */
  readonly busy = signal<string | null>(null);
  readonly pending = signal<PendingDelete | null>(null);
  /** The last rename or delete that worked, announced politely. */
  readonly status = signal('');
  /** Why the last count or delete failed, announced at once. */
  readonly failure = signal('');
  readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    const list = this.locations.list() ?? [];
    return q ? list.filter((item) => item.name.toLowerCase().includes(q)) : list;
  });
  // mutation-gate equivalent `this.pending().cards`: read only by the confirm, drawn while pending
  readonly message = computed(() => deleteMessage(this.pending()?.cards ?? 0));

  constructor() {
    this.locations.sessionChanged.pipe(takeUntilDestroyed()).subscribe(() => this.close());
  }

  ngOnInit() {
    this.locations.load();
  }

  close() {
    this.closed.emit();
  }

  /** Escape leaves a rename first, then the sheet. The delete confirm handles its own. */
  escape() {
    if (this.pending()) return;
    if (this.editing()) this.stopEdit();
    else this.close();
  }

  startEdit(item: StorageLocation) {
    this.problem.set('');
    this.editing.set({ ...item });
    this.focus('.lm-rename input');
  }

  /** Called only during a rename: by Cancel and Escape in it, and by a save that lands. */
  stopEdit() {
    // mutation-gate equivalent `this.editing().id`: never called outside a rename
    const id = this.editing()?.id;
    this.editing.set(null);
    // mutation-gate equivalent `"Stryker was here!"`: the message goes with the form, and startEdit clears it
    this.problem.set('');
    // mutation-gate equivalent `true`: never called outside a rename, so id is always set
    if (id) this.focus(`[data-rename="${id}"]`);
  }

  rename(name: string) {
    const item = this.editing();
    if (!item || this.busy()) return;
    const trimmed = name.trim();
    if (!trimmed) {
      this.problem.set('Enter a location name.');
      return;
    }
    if (trimmed === item.name) {
      this.stopEdit();
      return;
    }
    this.busy.set(item.id);
    this.problem.set('');
    this.locations
      .rename(item.id, trimmed)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (saved) => {
          this.busy.set(null);
          this.status.set(`Renamed to ${saved.name}.`);
          this.stopEdit();
        },
        error: (e) => {
          this.busy.set(null);
          this.problem.set(describeHttpError(e, 'The location could not be renamed.'));
        },
      });
  }

  /** Reads how many cards the location holds, then asks before deleting it. */
  askDelete(item: StorageLocation) {
    if (this.busy()) return;
    this.busy.set(item.id);
    this.status.set('');
    this.failure.set('');
    this.locations
      .usage(item.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: ({ cards }) => {
          this.busy.set(null);
          this.pending.set({ ...item, cards });
        },
        error: (e) => this.failed(e, 'The location could not be checked.'),
      });
  }

  cancelDelete() {
    this.pending.set(null);
  }

  confirmDelete() {
    const item = this.pending();
    // mutation-gate equivalent `false`: the confirm that calls this is drawn only while pending
    if (!item) return;
    this.pending.set(null);
    this.busy.set(item.id);
    this.locations
      .remove(item.id)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.busy.set(null);
          this.status.set(`Deleted ${item.name}.`);
          // The row and its buttons are gone: the find field is where the task goes on.
          this.focus('.lm-find input');
        },
        error: (e) => this.failed(e, 'The location could not be deleted.'),
      });
  }

  // mutation-gate equivalent `{}`: rows render the same untracked; tracking only saves DOM work
  trackId(_: number, item: StorageLocation) {
    return item.id;
  }

  private failed(e: unknown, fallback: string) {
    this.busy.set(null);
    this.failure.set(describeHttpError(e, fallback));
  }

  private focus(selector: string) {
    // mutation-gate equivalent `this.host.nativeElement.querySelector<HTMLElement>(selector).focus`: each selector names a control drawn in the state that asks for it
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }
}
