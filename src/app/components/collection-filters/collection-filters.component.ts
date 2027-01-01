import { ColorModeComponent } from '../filter-facets/color-mode.component';
import { CommonModule } from '@angular/common';
import {
  AfterViewChecked,
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Injector,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
  afterNextRender,
  inject,
  computed,
  effect,
  signal,
  untracked,
} from '@angular/core';
import { HeaderFitDirective } from '../../deck/deck-header/header-fit.directive';
import { BackEntry } from '../../shared/back-entry';
import { IntroState } from '../../shared/intro-state';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { filterRows, FilterVariant, setOption } from './filter-rows';
import { CardFilters, SortBy } from '../../models/card-filters';
import { CardLanguage } from '../../services/card-languages.service';
import { FilterChipsComponent } from '../filter-chips/filter-chips.component';
import { SelectMenuComponent, SelectMenuOption } from '../select-menu/select-menu.component';
import { SetIconComponent } from '../set-icon/set-icon.component';
import { ScrollEdgesDirective } from '../../directives/scroll-edges.directive';
import { BinderChoices } from './binder-choices';
import { RetryHoldDirective } from '../load-error/retry-hold';
import { BinderLocations } from '../../services/binder-locations';
import { BinderSearchComponent } from './binder-search.component';
import { CollectionCardDto } from '../../models/card.models';
import { FilterToken, SEARCH_OPTIONS, filterTokens, HostSheet } from './filter-tokens';
import { placeUnderTrigger } from '../../shared/menu-placement';
import { COLLECTION_PAGE_SIZE } from '../../services/collection-query-state';
import { CollectionChoices } from '../../services/collection-api.service';
import { TabKeysDirective } from '../../shared/tab-keys.directive';

/** What a host without the server's choices hands the panel: the values of its own cards. */
export interface HostChoices {
  choices: CollectionChoices;
  /** Offer "In your collection". */
  ownership: boolean;
  /** Offer "Only cards that break a rule". */
  rules: boolean;
}

/** How far a finger may move and still tap, in px: the widest of the browsers' own. */
const TAP_SLACK = 16;

@Component({
  selector: 'app-collection-filters',
  standalone: true,
  imports: [
    CommonModule,
    BinderSearchComponent,
    DialogFocusDirective,
    FilterChipsComponent,
    ColorModeComponent,
    ScrollEdgesDirective,
    HeaderFitDirective,
    SelectMenuComponent,
    SetIconComponent,
    RetryHoldDirective,
    TabKeysDirective,
  ],
  providers: [BinderChoices],
  templateUrl: './collection-filters.component.html',
  styleUrls: ['./collection-filters.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionFiltersComponent
  implements AfterViewInit, AfterViewChecked, OnChanges, OnDestroy
{
  /** The collection's and the deck's filters; a page with its own gives `host` instead. */
  @Input() filters!: CardFilters;
  @Input() host: HostSheet | null = null;
  @Input() variant: FilterVariant = 'binder';
  @Input() binderId = '';
  @Input() offline = false;
  @Input() matchingCopies?: number | null;
  @Input() copies = 0;
  @Input() languages: CardLanguage[] | null = null;
  @Input() sets: SelectMenuOption[] | null = null;
  @Input() cards: CollectionCardDto[] | null = null;
  @Input() queryError = '';
  /** Choices made by the host from its own cards; no binder is asked. */
  @Input() local: HostChoices | null = null;
  /** The search field's placeholder and accessible name, when they are not the collection's. */
  @Input() searchPlaceholder = 'Search this collection';
  @Input() searchLabel = 'Search this collection by name';
  readonly ownership = [
    { value: '', label: 'Any' },
    { value: 'owned', label: 'Owned' },
    { value: 'missing', label: 'Missing' },
  ] as const;
  @Output() changed = new EventEmitter<void>();
  @Output() opening = new EventEmitter<void>();
  @ViewChild('trigger', { static: true }) private trigger!: ElementRef<HTMLButtonElement>;
  @ViewChild('done', { static: true }) private done!: ElementRef<HTMLButtonElement>;
  @ViewChild('panel', { static: true }) private panel!: ElementRef<HTMLElement>;
  @ViewChild(HeaderFitDirective) private fit?: HeaderFitDirective;
  @ViewChild(BinderSearchComponent) private search?: BinderSearchComponent;
  private readonly element: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly cdr = inject(ChangeDetectorRef);
  readonly choices = inject(BinderChoices);
  readonly locations = inject(BinderLocations, { optional: true });
  readonly options = SEARCH_OPTIONS;
  readonly screen = inject(BreakpointsService);
  private readonly current = signal<CardFilters | null>(null, { equal: () => false });
  readonly rows = computed(() => {
    if (this.host || this.choices.waiting()) return null;
    const filters = this.current()!;
    return filterRows(this.local?.choices ?? this.choices.data(), filters, this.variant, {
      sets: this.local?.choices.set?.map(({ code, name }) => setOption(code, name)) ?? this.sets,
      tags: this.choices.initialTags(),
      languages: this.languages,
      locations: this.locations?.enabled() ? this.locations.options() : undefined,
      copies: this.copies,
    });
  });
  activeFinish: ReadonlySet<string> = new Set();
  activeCondition: ReadonlySet<string> = new Set();
  tokens: FilterToken[] = [];
  /** The deck's tool row: every filter but the one its search field already shows. */
  rowTokens: FilterToken[] = [];
  activeCost: ReadonlySet<string> = new Set();
  activeColors: ReadonlySet<string> = new Set();
  activeTypes: ReadonlySet<string> = new Set();
  activeRarities: ReadonlySet<string> = new Set();
  expanded = false;
  firstOpen = false;
  tagSearch = '';
  left = 0;
  /** A binder over one page has enough rows to hold room for before the choices arrive. */
  readonly pageSize = COLLECTION_PAGE_SIZE;
  private aligned: unknown;
  private watchedPair: Element | null = null;
  @ViewChild('scrim') private scrim?: ElementRef<HTMLElement>;
  // The panel grows after it opens (type and tag choices arrive): the pair is looked at again,
  // and the panel stays where it is.
  private readonly resize = new ResizeObserver(() => this.alignPair());
  /** The chip's place, held until the host has dropped its token. */
  private refocus: number | null = null;
  /** Held on a phone or touch screen while the panel is open, for the system Back button. */
  private backEntry?: BackEntry;
  /** Made on first use: a host's own mark is an input. */
  private get entry(): BackEntry {
    return (this.backEntry ??= new BackEntry('filtersPanel', this.host?.key ?? true));
  }
  private readonly intro = inject(IntroState).playing;
  private readonly injector = inject(Injector);
  /** A mouse window narrowed while the panel is open turns it into a sheet. */
  private readonly narrowed = effect(() => {
    if (this.screen.isPhone() && this.expanded) this.takeEntry();
  });

  /** A phone or touch screen: system Back closes the panel, and so does a tap outside it. */
  readonly takesBack = computed(() => this.screen.isPhone() || this.screen.isTouch());

  private takeEntry(): void {
    if (!this.entry.held) this.entry.push();
  }

  /**
   * The entry follows the panel, and the panel follows the entry: Back closes it, and
   * Forward onto its entry opens it again, so no entry is left that does nothing.
   */
  @HostListener('window:popstate')
  popped(): void {
    // Under the intro the app is inert: openOnArrival looks again when it is gone.
    if (this.intro() || this.entry.held === this.expanded) return;
    if (!this.expanded) return this.toggle();
    // A dropdown that is a sheet has an entry of its own. One that is a popover (a phone on
    // its side) has none: this Back is for it, and the panel takes its entry again.
    // Asked of the menus themselves: a host page's are its own, out of reach of a view query.
    const menu = SelectMenuComponent.opened();
    if (!menu) return this.close(true);
    menu.dismiss();
    this.entry.push();
  }

  /** A reload, or coming back, can land on the panel's entry: open it, so Back has its work. */
  ngAfterViewInit(): void {
    // Once, when the intro is gone: the app is inert under it.
    const arrival = effect(
      () => {
        if (this.intro()) return;
        arrival.destroy();
        // After the next render, which takes the app's inert off so Done can take focus; then
        // out of the render, which opening would start again.
        untracked(() =>
          afterNextRender(() => queueMicrotask(() => this.openOnArrival()), {
            injector: this.injector,
          }),
        );
      },
      { injector: this.injector },
    );
  }

  /** On its entry, but its page has not drawn it yet. */
  private arriving = false;

  private openOnArrival(): void {
    this.arriving = false;
    // A view taken down again by now has no popover to show.
    if (!this.panel.nativeElement.isConnected || !this.entry.waiting || this.expanded) return;
    // A reload with a dropdown open lands on its entry, above the panel's, and the dropdown
    // does not come back: step off it, and popped() opens the panel.
    if (history.state.dropdown !== undefined) return history.back();
    // The binder's header draws its tools unseen while it loads (MtgEngine#1194): a panel opened
    // then takes no focus, the page's name takes it, and that closes the panel.
    this.arriving = getComputedStyle(this.trigger.nativeElement).visibility === 'hidden';
    if (!this.arriving) this.toggle();
  }

  /** Where the finger on the scrim came down. */
  swipeFrom?: Touch;

  /**
   * A swipe closes at its start, and a tap is left to its click. Past a tap's slack the browser
   * sends no click, so none can land on the page once the scrim is gone.
   */
  swiped(finger: Touch): void {
    const from = this.swipeFrom!;
    const far = Math.hypot(finger.clientX - from.clientX, finger.clientY - from.clientY);
    // A second close before Back lands would give back a second entry.
    if (far > TAP_SLACK && this.expanded) this.close(true);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (this.expanded) {
      if (changes['binderId'] || (changes['offline'] && this.offline)) this.close(true);
      else if (changes['offline']) {
        this.loadChoices();
        this.follow();
      }
    }
    this.refresh();
    const index = this.refocus;
    if (changes['host'] && index !== null) {
      this.refocus = null;
      queueMicrotask(() => this.focusToken(index));
    }
  }

  private refresh(): void {
    if (this.host) {
      this.tokens = this.host.tokens;
      return;
    }
    this.current.set(this.filters);
    this.activeFinish = this.filters.activeAsSet(this.filters.finish || null);
    this.activeCondition = this.filters.activeAsSet(this.filters.condition || null);
    this.tokens = filterTokens(this.filters, this.languages);
    const { filters, locations } = this;
    if (filters.location && locations)
      this.tokens.push({
        get name() {
          return 'Location: ' + locations.label(filters.location);
        },
        remove: () => (filters.location = ''),
      });
    this.rowTokens = this.tokens.filter((token) => !token.inField);
    this.activeCost = this.filters.activeAsSet(this.filters.cmc);
    // Chip rows are OnPush. A token removal changes these sets outside their own handlers.
    this.activeColors = new Set(this.filters.colors);
    this.activeTypes = new Set(this.filters.types);
    this.activeRarities = new Set(this.filters.rarities);
  }

  ownershipIndex(): number {
    return this.ownership.findIndex((o) => o.value === this.filters.owned);
  }

  setOwned(value: CardFilters['owned']): void {
    this.filters.owned = value;
    this.apply();
  }

  toggleBreaksRule(): void {
    this.filters.breaksRule = !this.filters.breaksRule;
    this.apply();
  }

  select(key: 'finish' | 'condition', code: string): void {
    this.filters[key] = this.filters[key] === code ? '' : code;
    this.apply();
  }

  sort(value: string): void {
    this.filters.setSort(value as SortBy);
    this.apply();
  }

  includeColors(): void {
    this.filters.colorMode = 'includes';
    this.apply();
    this.trigger.nativeElement.focus({ preventScroll: true });
    this.cdr.markForCheck();
  }

  apply(): void {
    this.refresh();
    this.changed.emit();
    const focused = document.activeElement;
    if (this.expanded && this.panel.nativeElement.contains(focused)) {
      this.cdr.detectChanges();
      if (!focused?.isConnected) this.done.nativeElement.focus({ preventScroll: true });
    }
    this.cdr.markForCheck();
  }

  /** Once something is typed, the server's suggestions stand in for the binder's first tags. */
  tagOptions(all: SelectMenuOption[]): SelectMenuOption[] {
    if (!this.tagSearch) return all;
    return this.choices.tags().map((label) => ({ value: label, label, buttonPrefix: 'Tag' }));
  }

  /** The Tag button's own text: a typed tag may be in no suggestion. */
  chosenTag(): SelectMenuOption {
    return { value: this.filters.tag, label: this.filters.tag || 'Any', buttonPrefix: 'Tag' };
  }

  tagStatus(): string {
    const status = this.choices.tagStatus();
    if (status || !this.tagSearch || this.choices.tags().length) return status;
    return 'No matches. Try another name.';
  }

  /** The Tag menu's line; `reason` is the failure's, as its Try again's hold words it. */
  tagLine(reason: string): string {
    if (this.offline) return 'Tag suggestions need a connection.';
    if (!this.choices.unavailable()) return this.tagStatus();
    return ['Could not load tags.', reason].join(' ').trim();
  }

  /** The line goes when the list loads, so focus moves to the Location control first. */
  retryBox(event: Event, boxes: BinderLocations): void {
    const button = event.target as HTMLElement;
    const trigger = button.closest('.location-field')!.querySelector('button')!;
    boxes.load(() => {
      const at = document.activeElement;
      if (at === button || at === document.body) trigger.focus();
    });
  }

  findTag(text: string): void {
    this.tagSearch = text.trim();
    this.tag(text);
  }

  /** The button goes while the lookup runs, so focus moves to the find field first. */
  retryTags(event: Event): void {
    (event.target as Element).closest('section')!.querySelector('input')!.focus();
    this.choices.prefix(this.filters.tag);
  }

  tag(value: string): void {
    this.filters.tag = value;
    this.choices.prefix(value);
    this.apply();
  }

  private loadChoices(): void {
    if (this.variant === 'binder' && !this.offline && this.binderId) {
      this.choices.open(this.binderId);
      this.locations?.load();
    }
  }

  toggle(): void {
    if (this.expanded) {
      this.close(true);
      return;
    }
    this.opening.emit();
    this.left = this.fieldLeft();
    this.expanded = true;
    if (this.takesBack()) this.takeEntry();
    this.loadChoices();
    this.firstOpen = this.choices.waiting();
    this.cdr.detectChanges();
    this.scrim?.nativeElement.showPopover();
    this.panel.nativeElement.showPopover();
    this.panel.nativeElement.scrollTop = 0;
    this.holdButtonEnd();
    this.place();
    this.resize.observe(this.panel.nativeElement);
    this.done.nativeElement.focus({ preventScroll: true });
  }

  /**
   * A resized window or a turned iPad moves the button, and the panel with it. A frame later:
   * across the short-screen height the toolbar changes after the event.
   */
  @HostListener('window:resize')
  follow(): void {
    requestAnimationFrame(() => {
      if (!this.expanded) return;
      this.left = this.fieldLeft();
      this.cdr.detectChanges();
      this.holdButtonEnd();
      this.place();
    });
  }

  /** Taken on opening and on a window resize only: the button grows as filters are chosen. */
  private holdButtonEnd(): void {
    const end = this.trigger.nativeElement.getBoundingClientRect().right;
    this.panel.nativeElement.style.setProperty('--button-end', end + 'px');
  }

  private fieldLeft(): number {
    const field = this.element.nativeElement.querySelector('app-binder-search input');
    return (field ?? this.trigger.nativeElement).getBoundingClientRect().left;
  }

  /**
   * Set as a top, never a transform: a transform would become the containing block of the
   * fixed select menus inside the panel and carry them off their fields.
   */
  private place(): void {
    this.alignPair();
    placeUnderTrigger(this.panel.nativeElement, this.trigger.nativeElement);
  }

  /** CSS cannot tell that a row wrapped, and Finish sits differently once it has. */
  private alignPair(): void {
    const pair = this.panel.nativeElement.querySelector('.pair');
    if (!pair) return;
    // A panel already at its largest keeps its size when the text grows; this row does not.
    if (pair !== this.watchedPair) this.resize.observe((this.watchedPair = pair));
    pair.classList.remove('stacked');
    const [rarity, finish] = Array.from(pair.children) as HTMLElement[];
    pair.classList.toggle('stacked', !!finish && finish.offsetTop > rarity.offsetTop);
  }

  /** New rows may not change the panel's size, so the pair is looked at again for them. */
  ngAfterViewChecked(): void {
    // Out of the check, which opening would start again.
    if (this.arriving) queueMicrotask(() => this.arriving && this.openOnArrival());
    if (!this.expanded || this.aligned === this.rows()) return;
    this.aligned = this.rows();
    this.alignPair();
  }

  backFromHeader(event: Event): void {
    if (this.screen.isPhone() || (event.target === this.done.nativeElement && this.tokens.length))
      return;
    event.preventDefault();
    this.close(true);
  }

  retry(): void {
    this.done.nativeElement.focus({ preventScroll: true });
    this.choices.open(this.binderId);
    this.cdr.markForCheck();
  }

  close(focus: boolean): void {
    this.resize.disconnect();
    this.watchedPair = null;
    this.panel.nativeElement.hidePopover();
    this.expanded = false;
    this.releaseEntry();
    this.choices.close();
    if (focus) this.trigger.nativeElement.focus({ preventScroll: true });
    this.cdr.markForCheck();
  }

  /**
   * Giving the entry back lands on the address from before the panel, so a host that keeps its
   * filters there writes them again, after the router has taken the old one (its own popstate
   * work is queued a turn later). Back has already landed, and its router still holds the new one.
   */
  private releaseEntry(): void {
    const restore = this.host?.keepAddress();
    const landing = this.entry.held;
    this.entry.release();
    if (!restore) return;
    const write = () => setTimeout(restore);
    if (landing) addEventListener('popstate', write, { once: true });
    else write();
  }

  ngOnDestroy(): void {
    // A turn of the phone takes the panel down while it is open: it gives back as a close does.
    if (this.expanded && this.entry.held) this.releaseEntry();
    this.resize.disconnect();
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
    if (this.host) {
      this.refocus = index;
      return;
    }
    this.apply();
    this.cdr.detectChanges();
    this.focusToken(index);
  }

  private focusToken(index: number): void {
    // The next chip might just have come out of overflow. Fit before choosing focus.
    this.fit?.fit();
    const rest = this.element.nativeElement.querySelectorAll<HTMLButtonElement>(
      '.filter-token:not(.is-spare)',
    );
    const next = this.fit ? rest[index] : rest[Math.min(index, rest.length - 1)];
    (next ?? this.trigger.nativeElement).focus({ preventScroll: true });
  }

  /**
   * Every filter off, then focus where the person goes next. From the page's empty result
   * (`toSearch`) that is the search box; it falls back to the Filters button when the box
   * is not shown.
   */
  clear(toSearch = false): void {
    if (this.host) this.host.clear();
    else {
      this.filters.clearFilters();
      this.choices.prefix('');
      this.apply();
    }
    if (toSearch && this.search) this.search.focus();
    else (this.expanded ? this.done : this.trigger).nativeElement.focus({ preventScroll: true });
  }
}
