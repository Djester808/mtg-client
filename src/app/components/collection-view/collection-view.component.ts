import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  inject,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  ViewChild,
} from '@angular/core';
import type {
  CollectionDensity,
  CollectionLayout,
} from '../../collection/collection-detail/collection-detail.component';
import { SortBy, SortDir } from '../../models/card-filters';
import { CARD_GROUP_OPTIONS } from '../../services/card-grid-filter.service';
import { BinderGroup, BinderLocations } from '../../services/binder-locations';
import { SelectMenuComponent, SelectMenuOption } from '../select-menu/select-menu.component';
import { BuildToggleComponent } from '../build-toggle/build-toggle.component';
import { fitTop } from '../../shared/menu-placement';
import { TabKeysDirective } from '../../shared/tab-keys.directive';

const SORTS: Record<SortBy, string> = {
  name: 'Name',
  cmc: 'CMC',
  set: 'Set',
  rarity: 'Rarity',
  price: 'Price',
  quantity: 'Quantity',
  added: 'Added',
};

/** One choice of the Layout group. */
export interface ViewLayoutOption {
  value: string;
  label: string;
  icon: string;
}

const BINDER_LAYOUTS: ViewLayoutOption[] = [
  { value: 'list', label: 'List', icon: 'bi-list' },
  { value: 'visual', label: 'Grid', icon: 'bi-grid' },
];

/**
 * The View panel of a card page. The defaults are a binder's; the deck page passes its own
 * layouts, groupings, sorts and words (MtgEngine#847).
 */
@Component({
  selector: 'app-collection-view',
  standalone: true,
  imports: [CommonModule, SelectMenuComponent, BuildToggleComponent, TabKeysDirective],
  templateUrl: './collection-view.component.html',
  styleUrls: ['./collection-view.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionViewComponent implements OnChanges, OnDestroy {
  /** The layout on show: one of `layouts`. */
  @Input({ required: true }) layout!: string;
  @Input({ required: true }) group!: BinderGroup;
  @Input({ required: true }) sort!: SortBy;
  @Input({ required: true }) direction!: SortDir;
  @Input({ required: true }) density!: CollectionDensity;
  @Input({ required: true }) text!: boolean;
  @Input({ required: true }) zoom!: number;
  @Input({ required: true }) merged!: boolean;
  /** Whether the page is in Build: the Build toggle's pressed state (MtgEngine#451). */
  @Input() building = false;
  @Input() layouts = BINDER_LAYOUTS;
  /** The one word the button shows on a phone instead of its summary; left out, the summary. */
  @Input() phoneWord = '';
  /** The groupings offered; left out, the binder's. */
  @Input() groupOptions: SelectMenuOption[] | null = null;
  @Input() sorts: SelectMenuOption[] = Object.entries(SORTS).map(([value, label]) => ({
    value,
    label,
  }));
  /** Sort works inside each group, instead of turning off while grouped. */
  @Input() sortInGroups = false;
  /** Why the sort is off on this layout, or null while it works. */
  @Input() sortOff: string | null = null;
  @Input() showMerge = true;
  @Input() footer = 'Your account remembers layout, grouping, card size and Build mode';
  @Input() buildHint = 'Build opens card search beside the binder.';
  @Output() layoutChange = new EventEmitter<string>();
  @Output() build = new EventEmitter<void>();
  @Output() groupChange = new EventEmitter<BinderGroup>();
  @Output() sortChange = new EventEmitter<SortBy>();
  @Output() reverse = new EventEmitter<void>();
  @Output() densityChange = new EventEmitter<CollectionDensity>();
  @Output() textChange = new EventEmitter<boolean>();
  @Output() zoomChange = new EventEmitter<number>();
  @Output() mergeChange = new EventEmitter<void>();
  @Output() resetView = new EventEmitter<void>();
  @ViewChild('trigger', { static: true }) private trigger!: ElementRef<HTMLButtonElement>;
  @ViewChild('panel', { static: true }) private panel!: ElementRef<HTMLElement>;
  @ViewChild('layoutGroup', { static: true }) private layoutGroup!: ElementRef<HTMLElement>;
  private readonly locations = inject(BinderLocations, { optional: true });
  private readonly binderGroups = [...CARD_GROUP_OPTIONS, { value: 'location', label: 'Location' }];
  get groups() {
    return (
      this.groupOptions ?? (this.locations?.enabled() ? this.binderGroups : CARD_GROUP_OPTIONS)
    );
  }
  readonly densities = ['full', 'half', 'name'] as const;
  summary = '';
  /** The two halves of the summary: a narrow bar drops the word and keeps its icon. */
  // mutation-gate equivalent `"Stryker was here!"`: ngOnChanges sets it before the first render (the one host binds every input).
  layoutWord = '';
  // mutation-gate equivalent `"Stryker was here!"`: ngOnChanges sets it before the first render (the one host binds every input).
  order = '';
  displayIndex = 0;
  icon = '';
  layoutIndex = 0;
  /** Why the sort is off, or null while it works. */
  sortReason: string | null = null;
  expanded = false;
  /** Where the panel's top goes when it fits: 8 px under the trigger. */
  private start = 0;
  // The panel changes height while open (the grouped hint, the Show choices), so it is
  // re-placed then; observing also reports the size once before the first paint.
  private readonly resize = new ResizeObserver(() => this.place());

  ngOnChanges(): void {
    this.layoutIndex = this.layouts.findIndex((option) => option.value === this.layout);
    const shown = this.layouts[this.layoutIndex];
    this.layoutWord = shown.label;
    this.icon = shown.icon;
    this.sortReason =
      this.sortOff ??
      (this.sortInGroups || this.group === 'none' ? null : 'Groups set their own order');
    // Named from every binder grouping, not only those the picker offers now, so a saved
    // location grouping never reads "by undefined" while locations are off.
    // The offered wording first: a deck calls a grouping something else.
    const group = [...this.groups, ...this.binderGroups].find(
      (option) => option.value === this.group,
    );
    // A layout that turns the sort off (Free arrange) is named alone.
    this.order = this.sortOff
      ? ''
      : this.group === 'none'
        ? SORTS[this.sort] + (this.direction === 'desc' ? ' ↓' : ' ↑')
        : // mutation-gate equivalent `group.label`: binderGroups names every BinderGroup value.
          'by ' + group?.label;
    this.summary = [this.layoutWord, this.order].filter(Boolean).join(' · ');
    this.displayIndex =
      this.layout === 'list'
        ? Number(this.text)
        : this.text
          ? 3
          : this.densities.indexOf(this.density);
  }

  toggle(): void {
    if (this.expanded) {
      this.close();
      return;
    }
    const rect = this.trigger.nativeElement.getBoundingClientRect();
    const panel = this.panel.nativeElement;
    panel.style.setProperty('--anchor', window.innerWidth - rect.right + 'px');
    this.start = rect.bottom + 8;
    this.expanded = true;
    panel.showPopover();
    this.place();
    this.resize.observe(panel);
    panel.scrollTop = 0;
    // Focus enters on the layout on show: the Layout radio group's one Tab stop (MtgEngine#588).
    this.layoutGroup.nativeElement
      .querySelector<HTMLElement>('[aria-checked="true"]')!
      .focus({ preventScroll: true });
  }

  /**
   * Under the trigger, lifted only as far as keeps the whole panel, its Reset view footer
   * included, on screen (MtgEngine#451). A phone's sheet ignores it: it fills the screen.
   */
  private place(): void {
    const panel = this.panel.nativeElement;
    panel.style.setProperty(
      '--top',
      fitTop(this.start, panel.offsetHeight, window.innerHeight) + 'px',
    );
  }

  close(returnFocus = true): void {
    this.resize.disconnect();
    this.panel.nativeElement.hidePopover();
    this.expanded = false;
    if (returnFocus) this.trigger.nativeElement.focus({ preventScroll: true });
  }

  ngOnDestroy(): void {
    this.resize.disconnect();
  }

  @HostListener('document:keydown.escape', ['$event'])
  escape(event: Event): void {
    if (!this.expanded || event.defaultPrevented || SelectMenuComponent.isAnyOpen()) return;
    event.preventDefault();
    this.close();
  }

  @HostListener('document:pointerdown', ['$event'])
  @HostListener('document:focusin', ['$event'])
  outside(event: Event): void {
    if (!this.expanded) return;
    // A tap on an open list's backdrop focuses the page first; that tap is the list's to spend.
    if (event.type === 'focusin' && SelectMenuComponent.isAnyOpen()) return;
    const node = event.target as Node;
    if (!this.panel.nativeElement.contains(node) && !this.trigger.nativeElement.contains(node))
      this.close(event.type === 'pointerdown');
  }
}
