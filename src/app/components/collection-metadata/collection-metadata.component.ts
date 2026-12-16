import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  ViewChild,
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
import { describeHttpError } from '../../utils/http-error.utils';
import { LocationSelectComponent } from '../location-select/location-select.component';

@Component({
  selector: 'app-collection-metadata',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    SelectMenuComponent,
    LanguageOptionsPipe,
    LocationSelectComponent,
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
    const value = row
      ? ['nonfoil', 'foil', 'etched'].filter(
          (f) =>
            (f === 'nonfoil'
              ? row.quantity
              : f === 'foil'
                ? row.quantityFoil
                : (row.quantityEtched ?? 0)) > 0,
        )
      : ['nonfoil', 'foil', 'etched'];
    const options = value.map((f) => ({ value: f, label: this.finishLabels[f] }));
    this.finishMemo = { row, value, options };
    return this.finishMemo;
  }
  @Output() readonly saved = new EventEmitter<void>();
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly loaded = signal(false);
  /** Why the last tag typed was not added; cleared by the next one that is. */
  readonly tagMessage = signal('');
  // Instance fields rather than module constants: a module constant is evaluated once per
  // test run, so every mutant of it reruns the whole suite (the mutation gate timed out on it).
  private readonly finishLabels: Record<string, string> = {
    nonfoil: 'Nonfoil',
    foil: 'Foil',
    etched: 'Etched',
  };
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
  /** A merged finish can keep extra tags. Only adding another requires space. */
  get tagsOver(): number {
    return this.tags.length - this.maxTags;
  }
  ngOnChanges() {
    if (!this.finishes.includes(this.finish)) this.finish = this.finishes[0] ?? 'nonfoil';
    this.load();
  }
  load() {
    if (!this.collectionId || !this.rowId) return;
    const generation = ++this.generation;
    this.busy.set(true);
    this.error.set('');
    this.loaded.set(false);
    this.api.get(this.collectionId, this.rowId, this.finish).subscribe({
      next: (value) => {
        if (generation !== this.generation) return;
        this.originalLanguage = this.language = value.language;
        this.originalLocation = value.storageLocationId ?? null;
        this.locationDraft = undefined;
        this.condition = value.condition ?? '';
        this.purchasePrice = value.purchasePrice;
        this.currency = value.currency ?? 'USD';
        this.tags = value.tags;
        this.tagDraft = '';
        this.tagMessage.set('');
        this.loaded.set(true);
        this.busy.set(false);
      },
      error: (e) => {
        if (generation !== this.generation) return;
        this.error.set(describeHttpError(e, 'Card details could not load.'));
        this.busy.set(false);
      },
    });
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
    this.tags = tags;
    this.tagDraft = '';
    this.tagMessage.set(message);
  }
  /** Keyed on the text: a removal keeps every other chip (and its focus) in place. */
  trackTag = (_: number, tag: string): string => tag;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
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
  }
  save() {
    if (this.busy() || !this.loaded()) return;
    const metadata: CollectionMetadata = {
      finish: this.finish,
      language: this.language,
      condition: this.condition || null,
      purchasePrice: this.purchasePrice,
      currency: this.purchasePrice === null ? null : this.currency,
      tags: this.tags,
    };
    this.busy.set(true);
    this.error.set('');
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
        this.languageChanged.emit(metadata.language);
        this.saved.emit();
      },
      error: (e) => {
        if (generation !== this.generation) return;
        this.busy.set(false);
        if (e.status === 404 && metadata.storageLocationId) this.picker?.locations.load(true);
        this.error.set(describeHttpError(e, 'Card details could not be saved.'));
      },
    });
  }
}
