import { SearchInputComponent } from '../search-input/search-input.component';
import { SearchTogglesComponent } from '../search-toggles/search-toggles.component';
import { SEARCH_OPTIONS } from '../collection-filters/filter-tokens';
import { placeUnderTrigger } from '../../shared/menu-placement';
import {
  Component,
  Input,
  Output,
  EventEmitter,
  TemplateRef,
  ViewChild,
  HostListener,
  ElementRef,
  inject,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { CollectionUndoComponent } from '../collection-undo/collection-undo.component';
import { SelectMenuComponent } from '../select-menu/select-menu.component';
import type { CardSearchPanelComponent } from './card-search-panel.component';
type Sheet = 'Filters' | 'Rules' | null;

/** Shared toolbar and sheet. The panel owns the search state, Build supplies board and rules. */
@Component({
  selector: 'app-build-search-tools',
  standalone: true,
  imports: [
    NgTemplateOutlet,
    SearchInputComponent,
    SearchTogglesComponent,
    SelectMenuComponent,
    DialogFocusDirective,
    CollectionUndoComponent,
  ],
  templateUrl: './build-search-tools.component.html',
  styleUrl: './build-search-tools.component.scss',
  // The panel mutates its filters in place. Read them every time its view is checked.
})
export class BuildSearchToolsComponent {
  readonly bp = inject(BreakpointsService);
  readonly phone = this.bp.isNavCollapsed;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  @Input({ required: true }) search!: CardSearchPanelComponent;
  @Input({ required: true }) facets!: TemplateRef<unknown>;
  @Input() rules: TemplateRef<unknown> | null = null;
  @Input() narrow = false;
  @Input() deckQuery: string | null = null;
  @Output() deckQueryChange = new EventEmitter<string>();
  @Input() sheet: Sheet = null;
  @Output() sheetChange = new EventEmitter<Sheet>();
  get active() {
    if (this.search.commanderFilter)
      return (
        this.search.hasNarrowing ||
        this.search.matchCase ||
        this.search.matchWord ||
        this.search.useRegex
      );
    return this.phone() ? this.search.hasChanges : this.search.hasNarrowing;
  }
  escape(event: Event) {
    if (event.defaultPrevented || SelectMenuComponent.isAnyOpen()) return;
    event.preventDefault();
    this.closeSheet();
  }
  readonly searchOptions = SEARCH_OPTIONS;
  flagOn(key: (typeof SEARCH_OPTIONS)[number]['key']): boolean {
    return key === 'regex' ? this.search.useRegex : this.search[key];
  }
  toggleFlag(key: (typeof SEARCH_OPTIONS)[number]['key']) {
    if (key === 'matchCase') this.search.toggleMatchCase();
    else if (key === 'matchWord') this.search.toggleMatchWord();
    else this.search.toggleUseRegex();
  }
  private dialog?: HTMLDialogElement;
  @ViewChild('shade') set shade(ref: ElementRef<HTMLDialogElement> | undefined) {
    this.dialog = ref?.nativeElement;
    this.dialog?.showModal();
    this.placeFilters();
  }
  /** A desktop's Filters opens under its button, as the binder's panel does. */
  @HostListener('window:resize') placeFilters() {
    const button = this.host.nativeElement.querySelector('.tools .filters');
    if (!this.dialog || this.phone() || this.sheet !== 'Filters' || !button) return;
    const panel = this.dialog.querySelector<HTMLElement>('.sheet')!;
    placeUnderTrigger(panel, button);
    panel.style.setProperty('--anchor', button.getBoundingClientRect().left + 'px');
  }
  closeSheet() {
    // Release native modal focus before appDialogFocus returns it to the opener.
    this.dialog?.close();
    this.sheetChange.emit(null);
  }
}
