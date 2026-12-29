import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnInit,
  ViewChild,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, takeUntil } from 'rxjs';
import { LOCATION_CAP, StorageLocationsService } from '../../services/storage-locations.service';
import { LocationManagerComponent } from '../location-manager/location-manager.component';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { SelectMenuComponent } from '../select-menu/select-menu.component';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { NEEDS_CONNECTION } from '../../shared/needs-connection.directive';
import { describeHttpError } from '../../utils/http-error.utils';
import { RetryHoldDirective } from '../load-error/retry-hold';

interface Choice {
  id: string | null;
  name: string;
  create?: boolean;
}

@Component({
  selector: 'app-location-select',
  standalone: true,
  imports: [
    CommonModule,
    SelectMenuComponent,
    LocationManagerComponent,
    NeedsConnectionDirective,
    RetryHoldDirective,
  ],
  templateUrl: './location-select.component.html',
  styleUrls: ['./location-select.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LocationSelectComponent implements OnInit {
  readonly locations = inject(StorageLocationsService);
  private readonly destroy = inject(DestroyRef);
  private readonly dismissed = new Subject<void>();
  @ViewChild(SelectMenuComponent) menu?: SelectMenuComponent;
  @ViewChild(LocationManagerComponent) private manager?: LocationManagerComponent;
  readonly offline = inject(OfflineNoticeService).offline;
  readonly reason = NEEDS_CONNECTION;
  /** Undefined is no choice yet: a language move leaves it to the destination rule. */
  @Input() value: string | null | undefined = null;
  /** What the trigger says while value is undefined. */
  @Input() unsetLabel = 'Keep destination location';
  /** What the field is, in the trigger's accessible name: the host's visible label for it. */
  @Input() name = 'Location';
  @Input() disabled = false;
  @Output() readonly chosen = new EventEmitter<string | null>();
  /** A location was deleted (from this picker's manager or another): its cards now have none. */
  @Output() readonly locationRemoved = new EventEmitter<string>();

  readonly query = signal('');
  readonly saving = signal(false);
  readonly problem = signal('');
  /** The manager sheet is open, from the cap message or the field's own link. */
  readonly managing = signal(false);
  /** A create was refused at the cap: the message offers the manager as the way to free a slot. */
  // mutation-gate equivalent `this.locations.list().length`: a create, and so its refusal, needs the loaded list
  readonly capped = computed(
    () => !!this.problem() && (this.locations.list()?.length ?? 0) >= LOCATION_CAP,
  );
  readonly options = computed(() => {
    const list = this.locations.list();
    if (!list) return [];
    const name = this.query().trim();
    const q = name.toLowerCase();
    const choices: Choice[] = list.filter((item) => item.name.toLowerCase().includes(q));
    if (!name) choices.unshift({ id: null, name: 'No location' });
    else if (!choices.some((item) => item.name.toLowerCase() === q))
      choices.push({ id: null, name, create: true });
    return choices;
  });

  readonly rows = computed(() =>
    this.options().map((item) => ({
      value: item.id ?? (item.create ? 'create' : ''),
      label: item.create ? 'Create “' + item.name + '”' : item.name,
    })),
  );
  select(value: string) {
    const index = this.rows().findIndex((row) => row.value === value);
    // mutation-gate equivalent `true`: the menu only emits the values of these rows
    if (index >= 0) this.pick(this.options()[index]);
  }

  constructor() {
    this.locations.sessionChanged.pipe(takeUntilDestroyed()).subscribe(() => this.close());
    this.locations.removed
      .pipe(takeUntilDestroyed())
      .subscribe((id) => this.locationRemoved.emit(id));
  }

  ngOnInit() {
    if (this.value) this.locations.load();
  }

  get label() {
    if (this.value === undefined) return this.unsetLabel;
    if (this.value === null) return 'No location';
    if (this.locations.loading()) return 'Loading locations…';
    return (
      this.locations.list()?.find((item) => item.id === this.value)?.name ?? 'Location unavailable'
    );
  }

  open() {
    this.locations.load(
      !!this.value && !this.locations.list()?.some((item) => item.id === this.value),
    );
  }

  close() {
    this.menu?.dismiss();
  }

  /** The line goes when the list loads: focus then goes to the search field, not the page. */
  retry(event: Event) {
    const button = event.target as HTMLElement;
    const field = button.closest('section')!.querySelector('input')!;
    this.locations.load(false, () => {
      const at = document.activeElement;
      if (at === button || at === document.body) field.focus();
    });
  }

  cancelCreate() {
    // Reset before the next opening measures the choices.
    this.edit('');
    this.dismissed.next();
    this.saving.set(false);
  }

  edit(value: string) {
    this.problem.set('');
    this.query.set(value);
  }

  pick(choice: Choice) {
    if (!choice.create) {
      this.choose(choice.id);
      return;
    }
    this.saving.set(true);
    this.locations
      .create(choice.name)
      .pipe(takeUntil(this.dismissed), takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (item) => this.choose(item.id),
        error: (e) => {
          this.saving.set(false);
          this.problem.set(describeHttpError(e, 'Location could not be created.'));
        },
      });
  }

  /**
   * Opens the manager. `returnFocusTo` names the opener when a delete's refetch can rebuild it;
   * from the cap message, focus goes back to this picker's search, since the message goes away.
   */
  manage(returnFocusTo: string | null = null) {
    this.manageReturn.set(returnFocusTo);
    this.managing.set(true);
  }
  readonly manageReturn = signal<string | null>(null);

  backFromManager() {
    // Only a suspended menu reports Back, and the template that suspends it draws the manager.
    // mutation-gate equivalent `this.manager.pending`: the manager exists whenever this runs
    // mutation-gate equivalent `this.manager.escape`: the manager exists whenever this runs
    if (this.manager?.pending()) this.manager.cancelDelete();
    else this.manager?.escape();
  }

  /** Back from the manager: a refusal it may have resolved is stale, so the next try is fresh. */
  endManage() {
    this.managing.set(false);
    this.problem.set('');
  }

  private choose(id: string | null) {
    this.chosen.emit(id);
    this.close();
  }
}
