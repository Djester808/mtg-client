import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnInit,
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
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { describeHttpError } from '../../utils/http-error.utils';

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
    DialogFocusDirective,
    LocationManagerComponent,
    NeedsConnectionDirective,
    ToBodyDirective,
  ],
  templateUrl: './location-select.component.html',
  styleUrls: ['./location-select.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LocationSelectComponent implements OnInit {
  readonly locations = inject(StorageLocationsService);
  private readonly destroy = inject(DestroyRef);
  private readonly dismissed = new Subject<void>();
  private static count = 0;
  readonly id = 'location-list-' + ++LocationSelectComponent.count;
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
  readonly opened = signal(false);
  readonly query = signal('');
  readonly active = signal(-1);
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
    this.edit('');
    this.opened.set(true);
  }

  close() {
    this.dismissed.next();
    this.saving.set(false);
    this.opened.set(false);
  }

  edit(value: string) {
    this.problem.set('');
    this.active.set(-1);
    this.query.set(value);
  }

  key(event: KeyboardEvent, list: HTMLElement) {
    if (event.isComposing || this.saving()) return;
    const count = this.options().length;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (this.active() >= 0 && this.active() < count) this.pick(this.options()[this.active()]);
    } else if (count && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const i = this.active();
      this.active.set(event.key === 'ArrowDown' ? (i + 1) % count : i <= 0 ? count - 1 : i - 1);
      list.children[this.active()].scrollIntoView({ block: 'nearest' });
    }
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
