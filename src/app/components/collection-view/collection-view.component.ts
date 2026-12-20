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
import { SelectMenuComponent } from '../select-menu/select-menu.component';

const SORTS: Record<SortBy, string> = {
  name: 'Name',
  cmc: 'CMC',
  set: 'Set',
  rarity: 'Rarity',
  price: 'Price',
  quantity: 'Quantity',
  added: 'Added',
};

@Component({
  selector: 'app-collection-view',
  standalone: true,
  imports: [CommonModule, SelectMenuComponent],
  templateUrl: './collection-view.component.html',
  styleUrls: ['./collection-view.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionViewComponent implements OnChanges {
  @Input({ required: true }) layout!: CollectionLayout;
  @Input({ required: true }) group!: BinderGroup;
  @Input({ required: true }) sort!: SortBy;
  @Input({ required: true }) direction!: SortDir;
  @Input({ required: true }) density!: CollectionDensity;
  @Input({ required: true }) text!: boolean;
  @Input({ required: true }) zoom!: number;
  @Input({ required: true }) merged!: boolean;
  @Output() layoutChange = new EventEmitter<CollectionLayout>();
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
  @ViewChild('first', { static: true }) private first!: ElementRef<HTMLButtonElement>;
  private readonly locations = inject(BinderLocations, { optional: true });
  private readonly binderGroups = [...CARD_GROUP_OPTIONS, { value: 'location', label: 'Location' }];
  get groups() {
    return this.locations?.enabled() ? this.binderGroups : CARD_GROUP_OPTIONS;
  }
  readonly sorts = Object.entries(SORTS);
  readonly densities = ['full', 'half', 'name'] as const;
  summary = '';
  /** The two halves of the summary: a narrow bar drops the word and keeps its icon. */
  // mutation-gate equivalent `"Stryker was here!"`: ngOnChanges sets it before the first render (the one host binds every input).
  layoutWord = '';
  // mutation-gate equivalent `"Stryker was here!"`: ngOnChanges sets it before the first render (the one host binds every input).
  order = '';
  displayIndex = 0;
  expanded = false;

  ngOnChanges(): void {
    this.layoutWord = this.layout === 'list' ? 'List' : 'Grid';
    // Named from every binder grouping, not only those the picker offers now, so a saved
    // location grouping never reads "by undefined" while locations are off.
    const group = this.binderGroups.find((option) => option.value === this.group);
    this.order =
      this.group === 'none'
        ? SORTS[this.sort] + (this.direction === 'desc' ? ' ↓' : ' ↑')
        : // mutation-gate equivalent `group.label`: binderGroups names every BinderGroup value.
          'by ' + group?.label;
    this.summary = this.layoutWord + ' · ' + this.order;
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
    panel.style.setProperty('--start', rect.bottom + 8 + 'px');
    this.expanded = true;
    panel.showPopover();
    panel.scrollTop = 0;
    this.first.nativeElement.focus({ preventScroll: true });
  }

  close(returnFocus = true): void {
    this.panel.nativeElement.hidePopover();
    this.expanded = false;
    if (returnFocus) this.trigger.nativeElement.focus({ preventScroll: true });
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
    const node = event.target as Node;
    if (!this.panel.nativeElement.contains(node) && !this.trigger.nativeElement.contains(node))
      this.close(event.type === 'pointerdown');
  }
}
