import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
  inject,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CardFilters } from '../../models/card-filters';
import { CardLanguage, LanguageOptionsPipe } from '../../services/card-languages.service';
import { FilterChipsComponent } from '../filter-chips/filter-chips.component';
import { COLOR_CHIPS, CMC_CHIPS, RARITY_CHIPS } from '../filter-chips/filter-chip-sets';
import { SelectMenuComponent, SelectMenuOption } from '../select-menu/select-menu.component';
import { SetIconComponent } from '../set-icon/set-icon.component';
import { BinderChoices } from './binder-choices';
import { BinderLocations } from '../../services/binder-locations';
import { BinderSearchComponent } from './binder-search.component';
import { CollectionCardDto } from '../../models/card.models';
import { FilterToken, SEARCH_OPTIONS, filterTokens } from './filter-tokens';

@Component({
  selector: 'app-collection-filters',
  standalone: true,
  imports: [
    CommonModule,
    BinderSearchComponent,
    FormsModule,
    FilterChipsComponent,
    LanguageOptionsPipe,
    SelectMenuComponent,
    SetIconComponent,
  ],
  providers: [BinderChoices],
  templateUrl: './collection-filters.component.html',
  styleUrls: ['./collection-filters.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionFiltersComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) filters!: CardFilters;
  @Input() binderId = '';
  @Input() offline = false;
  @Input() total = 0;
  @Input() totalRows = 0;
  @Input() languages: CardLanguage[] | null = null;
  @Input() sets: SelectMenuOption[] | null = null;
  @Input() cards: CollectionCardDto[] | null = null;
  @Input() queryError = '';
  @Output() changed = new EventEmitter<void>();
  @Output() opening = new EventEmitter<void>();
  @ViewChild('trigger', { static: true }) private trigger!: ElementRef<HTMLButtonElement>;
  @ViewChild('done', { static: true }) private done!: ElementRef<HTMLButtonElement>;
  @ViewChild('panel', { static: true }) private panel!: ElementRef<HTMLElement>;
  @ViewChild(BinderSearchComponent) private search?: BinderSearchComponent;
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly cdr = inject(ChangeDetectorRef);
  readonly choices = inject(BinderChoices);
  readonly locations = inject(BinderLocations, { optional: true });
  readonly colors = COLOR_CHIPS;
  readonly costs = CMC_CHIPS;
  readonly rarities = RARITY_CHIPS;
  readonly options = SEARCH_OPTIONS;
  tokens: FilterToken[] = [];
  activeCost: ReadonlySet<string> = new Set();
  activeColors: ReadonlySet<string> = new Set();
  activeTypes: ReadonlySet<string> = new Set();
  activeRarities: ReadonlySet<string> = new Set();
  expanded = false;
  room = 0;
  right = 0;

  ngOnChanges(changes: SimpleChanges): void {
    if (this.expanded && (changes['binderId'] || changes['offline'])) this.close(true);
    this.refresh();
  }

  private refresh(): void {
    this.tokens = filterTokens(this.filters, this.languages);
    const { filters, locations } = this;
    if (filters.location && locations)
      this.tokens.push({
        get name() {
          return 'Location: ' + locations.label(filters.location);
        },
        remove: () => (filters.location = ''),
      });
    this.activeCost = this.filters.activeAsSet(this.filters.cmc);
    // Chip rows are OnPush. A token removal changes these sets outside their own handlers.
    this.activeColors = new Set(this.filters.colors);
    this.activeTypes = new Set(this.filters.types);
    this.activeRarities = new Set(this.filters.rarities);
  }

  apply(): void {
    this.refresh();
    this.changed.emit();
  }

  tag(value: string): void {
    this.filters.tag = value;
    this.choices.prefix(value);
    this.apply();
  }

  toggle(): void {
    if (this.expanded) {
      this.close(true);
      return;
    }
    this.opening.emit();
    const rect = this.trigger.nativeElement.getBoundingClientRect();
    this.room = window.innerHeight - rect.bottom - 20;
    this.right = window.innerWidth - rect.right;
    this.expanded = true;
    if (!this.offline && this.binderId) {
      this.choices.open(this.binderId, this.filters.tag);
      this.locations?.load();
    }
    this.cdr.detectChanges();
    this.panel.nativeElement.showPopover();
    this.done.nativeElement.focus({ preventScroll: true });
  }

  close(focus: boolean): void {
    this.panel.nativeElement.hidePopover();
    this.expanded = false;
    this.choices.close();
    if (focus) this.trigger.nativeElement.focus({ preventScroll: true });
    this.cdr.markForCheck();
  }

  ngOnDestroy(): void {
    this.choices.close();
  }

  @HostListener('document:keydown.escape', ['$event'])
  escape(event: Event): void {
    if (this.expanded && !event.defaultPrevented && !SelectMenuComponent.isAnyOpen()) {
      event.preventDefault();
      this.close(true);
    }
  }

  @HostListener('document:pointerdown', ['$event'])
  @HostListener('document:focusin', ['$event'])
  outside(event: Event): void {
    if (!this.expanded) return;
    const target = event.target as HTMLElement;
    if (!this.panel.nativeElement.contains(target) && !this.trigger.nativeElement.contains(target))
      this.close(event.type === 'pointerdown');
  }

  trackToken(_: number, token: FilterToken): string {
    return token.name;
  }

  remove(token: FilterToken, index: number): void {
    token.remove();
    this.apply();
    this.cdr.detectChanges();
    const rest = this.host.nativeElement.querySelectorAll<HTMLButtonElement>('.filter-token');
    (rest[Math.min(index, rest.length - 1)] ?? this.trigger.nativeElement).focus();
  }

  /**
   * Every filter off, then focus where the person goes next. From the page's empty result
   * (`toSearch`) that is the search box; it falls back to the Filters button when the box
   * is not shown.
   */
  clear(toSearch = false): void {
    this.filters.clearFilters();
    this.choices.prefix('');
    this.apply();
    // A call from outside this template does not mark this OnPush view.
    this.cdr.markForCheck();
    if (toSearch && this.search) this.search.focus();
    else (this.expanded ? this.done : this.trigger).nativeElement.focus();
  }
}
