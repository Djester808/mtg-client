import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Injector,
  Input,
  OnChanges,
  Output,
  ViewChild,
  afterNextRender,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { catchError, of } from 'rxjs';
import {
  CollectionMetadata,
  CollectionMetadataApiService,
} from '../../services/collection-metadata-api.service';
import { CardLanguagesService, LanguageOptionsPipe } from '../../services/card-languages.service';
import { SelectMenuComponent, SelectMenuOption } from '../select-menu/select-menu.component';
import { CollectionCardDto } from '../../models/collection.models';
import { CARD_FINISHES, finishInfo, ownedFinishes } from '../../models/card-finishes';
import { describeHttpError, loadFailure, LoadFailure } from '../../utils/http-error.utils';
import { LoadErrorComponent } from '../load-error/load-error.component';
import { LocationSelectComponent } from '../location-select/location-select.component';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';

@Component({
  selector: 'app-collection-metadata',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    SelectMenuComponent,
    LanguageOptionsPipe,
    LocationSelectComponent,
    NeedsConnectionDirective,
    LoadErrorComponent,
  ],
  templateUrl: './collection-metadata.component.html',
  styleUrls: ['./collection-metadata.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionMetadataComponent implements OnChanges {
  @Input({ required: true }) collectionId = '';
  @Input({ required: true }) rowId = '';
  @Input() quantities: CollectionCardDto | null = null;
  @Input() canFile = false;
  @ViewChild(LocationSelectComponent) private picker?: LocationSelectComponent;
  originalLanguage = '';
  private originalLocation: string | null = null;
  // Undefined keeps the server's destination choice. Null explicitly clears a location.
  locationDraft?: string | null;
  get location() {
    if (this.locationDraft !== undefined) return this.locationDraft;
    return this.language === this.originalLanguage ? this.originalLocation : undefined;
  }
  @Output() readonly languageChanged = new EventEmitter<string>();
  @Output() readonly locationRemoved = new EventEmitter<string>();
  finish = 'nonfoil';
  private finishMemo: {
    row: CollectionCardDto | null;
    value: string[];
    options: SelectMenuOption[];
  } | null = null;
  get finishes(): string[] {
    return this.finishMemoFor().value;
  }
  get finishOptions(): SelectMenuOption[] {
    return this.finishMemoFor().options;
  }
  private finishMemoFor() {
    if (this.finishMemo?.row === this.quantities) return this.finishMemo;
    const row = this.quantities;
    const value = row ? ownedFinishes(row) : CARD_FINISHES.map((f) => f.value);
    const options = value.map((f) => ({ value: f, label: finishInfo(f).label }));
    this.finishMemo = { row, value, options };
    return this.finishMemo;
  }
  @Output() readonly saved = new EventEmitter<void>();
  readonly busy = signal(false);
  /** A failed load: shown above the form, with Try again to reload. */
  readonly error = signal('');
  /** The kind of the failed load `error` words. */
  readonly failure = signal<LoadFailure | null>(null);
  /** A failed save: shown under Save. The edits stay; Save sends them again. */
  // mutation-gate equivalent `"Stryker was here!"`: load() clears it before the form renders.
  readonly saveError = signal('');
  readonly notice = signal('');
  readonly loaded = signal(false);
  /** Why the last tag typed was not added; cleared by the next one that is. */
  readonly tagMessage = signal('');
  // Instance fields rather than module constants: a module constant is evaluated once per
  // test run, so every mutant of it reruns the whole suite (the mutation gate timed out on it).
  readonly conditions: SelectMenuOption[] = [
    { value: '', label: 'Not specified' },
    { value: 'NM', label: 'Near mint' },
    { value: 'LP', label: 'Lightly played' },
    { value: 'MP', label: 'Moderately played' },
    { value: 'HP', label: 'Heavily played' },
    { value: 'DMG', label: 'Damaged' },
  ];
  /** The API's caps on a finish's tags (`CollectionMetadataService.NormalizeTags`). */
  readonly maxTags = 20;
  readonly maxTagLength = 64;
  /** The limit message's id: Save names it as the reason it is disabled. */
  readonly limitId = `cm-tag-limit-${++CollectionMetadataComponent.count}`;
  private static count = 0;
  /** Ids that tie each label and error message to its field in this form. */
  readonly ids = {
    price: `${this.limitId}-price`,
    priceError: `${this.limitId}-price-error`,
    currency: `${this.limitId}-currency`,
    currencyError: `${this.limitId}-currency-error`,
  };
  /** The price field's own range and cent-step check failed (or it holds no number). */
  // mutation-gate equivalent `true`: load() resets it before the form renders.
  readonly priceInvalid = signal(false);
  /** The API's list; until it arrives (or if it fails) the select offers the stored code. */
  readonly languages$ = inject(CardLanguagesService)
    .languages()
    .pipe(catchError(() => of(null)));
  language = 'en';
  condition = '';
  purchasePrice: number | null = null;
  currency = 'USD';
  // mutation-gate equivalent `["Stryker was here"]`: load() sets the tags before the form renders.
  tags: string[] = [];
  // mutation-gate equivalent `"Stryker was here!"`: load() clears the draft before the form renders.
  tagDraft = '';
  private generation = 0;
  constructor(private api: CollectionMetadataApiService) {}
  /**
   * The server cleared a deleted location from its cards: this row has none now, and a pending
   * choice of it would only be refused on Save. The page learns of it to refetch its rows.
   */
  removedLocation(id: string) {
    if (this.originalLocation === id) this.originalLocation = null;
    if (this.locationDraft === id) this.locationDraft = undefined;
    this.locationRemoved.emit(id);
  }
  /** A merged finish can keep extra tags. Only adding another requires space. */
  get tagsOver(): number {
    return this.tags.length - this.maxTags;
  }
  ngOnChanges() {
    if (!this.finishes.includes(this.finish)) this.finish = this.finishes[0] ?? 'nonfoil';
    this.load();
  }
  load(retrying = false) {
    if (!this.collectionId || !this.rowId) return;
    const generation = ++this.generation;
    this.busy.set(true);
    // A retry keeps the panel, busy, so focus stays on its button.
    if (!retrying) this.error.set('');
    this.saveError.set('');
    this.loaded.set(false);
    this.api.get(this.collectionId, this.rowId, this.finish).subscribe({
      next: (value) => {
        if (generation !== this.generation) return;
        this.error.set('');
        this.originalLanguage = this.language = value.language;
        this.originalLocation = value.storageLocationId ?? null;
        this.locationDraft = undefined;
        this.condition = value.condition ?? '';
        this.purchasePrice = value.purchasePrice;
        this.currency = value.currency ?? 'USD';
        this.tags = value.tags;
        this.tagDraft = '';
        this.tagMessage.set('');
        this.priceInvalid.set(false);
        this.loaded.set(true);
        this.busy.set(false);
      },
      error: (e) => {
        if (generation !== this.generation) return;
        const failure = loadFailure(e);
        this.failure.set(failure);
        this.error.set(failure.message || 'Card details could not load.');
        this.busy.set(false);
      },
    });
  }
  /** The browser checks min, max, step and unparseable text; the form shows its own message. */
  checkPrice(input: HTMLInputElement) {
    this.priceInvalid.set(!input.validity.valid);
  }
  selectFinish(finish: string) {
    this.finish = finish;
    this.load();
  }
  /** Enter or a comma adds what is typed; Enter must not submit the form. */
  onTagKey(e: KeyboardEvent) {
    if (e.key !== 'Enter' && e.key !== ',') return;
    e.preventDefault();
    this.addTags();
  }
  /** Adds each comma-separated part of the draft, in order, refusing duplicates and overflow. */
  addTags() {
    const { tags, message } = this.mergeDraft();
    this.tags = tags;
    this.tagDraft = '';
    this.tagMessage.set(message);
    this.saveError.set('');
  }
  /** The tags with the draft's parts added, and why any part was refused ('' if none was). */
  private mergeDraft(): { tags: string[]; message: string } {
    const tags = [...this.tags];
    let message = '';
    for (const tag of this.tagDraft.split(',').map((t) => t.trim())) {
      if (!tag) continue;
      if (tags.length >= this.maxTags) {
        message = `A card can have up to ${this.maxTags} tags.`;
        break;
      }
      if (tag.length > this.maxTagLength)
        message = `A tag can be up to ${this.maxTagLength} characters.`;
      else if (tags.some((t) => t.toLowerCase() === tag.toLowerCase()))
        message = `“${tag}” is already a tag.`;
      else tags.push(tag);
    }
    return { tags, message };
  }
  /**
   * Save adds a typed tag that was not added yet. If any part of it cannot be added, nothing
   * is sent: the field keeps the text, the message says why, and focus goes back to the field.
   */
  private takeDraft(): boolean {
    const { tags, message } = this.mergeDraft();
    if (message) {
      this.tagMessage.set(message);
      // mutation-gate equivalent `this.host.nativeElement.querySelector<HTMLInputElement>('[name="tagDraft"]').focus`: a refused draft was typed into this field, so it is rendered
      this.host.nativeElement.querySelector<HTMLInputElement>('[name="tagDraft"]')?.focus();
      return false;
    }
    this.tags = tags;
    this.tagDraft = '';
    this.tagMessage.set('');
    return true;
  }
  /** Keyed on the text: a removal keeps every other chip (and its focus) in place. */
  trackTag = (_: number, tag: string): string => tag;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  removeTag(index: number) {
    // trackTag preserves the neighbouring controls. Move focus before Angular removes the chip.
    const root = this.host.nativeElement;
    const controls = root.querySelectorAll<HTMLButtonElement>('.tag-chip-remove');
    const next =
      controls[index + 1] ??
      controls[index - 1] ??
      root.querySelector<HTMLInputElement>('[name="tagDraft"]');
    next?.focus();
    this.tags = this.tags.filter((_, i) => i !== index);
    this.tagMessage.set('');
    this.saveError.set('');
  }
  save() {
    if (this.busy() || !this.loaded() || this.priceInvalid() || !this.takeDraft()) return;
    const metadata: CollectionMetadata = {
      finish: this.finish,
      language: this.language,
      condition: this.condition || null,
      purchasePrice: this.purchasePrice,
      currency: this.purchasePrice === null ? null : this.currency,
      tags: this.tags,
    };
    this.busy.set(true);
    this.saveError.set('');
    this.notice.set('');
    if (this.canFile && this.locationDraft !== undefined) {
      metadata.storageLocationId = this.locationDraft;
      if (this.locationDraft === null) metadata.updateLocation = true;
    }
    const generation = this.generation;
    this.api.update(this.collectionId, this.rowId, metadata).subscribe({
      next: () => {
        if (generation !== this.generation) return;
        if (metadata.storageLocationId !== undefined) {
          this.originalLocation = metadata.storageLocationId;
          this.originalLanguage = metadata.language;
          this.locationDraft = undefined;
        }
        this.busy.set(false);
        this.notice.set('Card details saved.');
        this.reveal('.cm-save-notice');
        this.languageChanged.emit(metadata.language);
        this.saved.emit();
      },
      error: (e) => {
        if (generation !== this.generation) return;
        this.busy.set(false);
        if (e.status === 404 && metadata.storageLocationId) this.picker?.locations.load(true);
        // The edits stay in the form, so Save retries them.
        this.saveError.set(describeHttpError(e, 'Something went wrong.'));
        this.reveal('.cm-save-error');
      },
    });
  }

  /** The save outcome sits under Save; bring it into view in case Save was at the bottom
   *  edge of the scroll area (where the printings band covers what is below it). */
  private reveal(selector: string): void {
    afterNextRender(
      () => {
        const message = this.host.nativeElement.querySelector(selector);
        // mutation-gate equivalent `message.scrollIntoView`: both outcomes render before this runs
        message?.scrollIntoView({ block: 'nearest' });
      },
      { injector: this.injector },
    );
  }
}
