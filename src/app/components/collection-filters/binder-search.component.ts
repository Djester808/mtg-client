import { TileArtComponent } from '../tile-art/tile-art.component';
import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  ElementRef,
  ViewChild,
  Input,
  Output,
  OnDestroy,
  ViewChildren,
  QueryList,
  computed,
  input,
  signal,
} from '@angular/core';
import { CardDto, CollectionCardDto } from '../../models/card.models';
import { ManaCostComponent } from '../mana-cost/mana-cost.component';
import { SearchClearComponent } from '../search-clear/search-clear.component';
import { SetIconComponent } from '../set-icon/set-icon.component';
import { binderMatches } from './binder-matches';

@Component({
  selector: 'app-binder-search',
  standalone: true,
  imports: [
    TileArtComponent,
    CommonModule,
    ManaCostComponent,
    SearchClearComponent,
    SetIconComponent,
  ],
  templateUrl: './binder-search.component.html',
  styleUrls: ['./binder-search.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BinderSearchComponent implements AfterViewInit, OnDestroy {
  /** The placeholder while the field has room for it. */
  @Input() fullPlaceholder = 'Search this collection';
  /** The field's accessible name. */
  @Input() label = 'Search this collection by name';
  @ViewChild('sizer') private sizer!: ElementRef<HTMLElement>;
  private readonly resize = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target === this.box.nativeElement) this.room = entry.contentRect.width;
      else this.needed = entry.contentRect.width;
    }
    const box = this.box.nativeElement;
    box.placeholder = this.room >= this.needed ? this.fullPlaceholder : 'Search';
    this.refit();
  });
  private popup?: HTMLElement;
  private readonly refit = (event?: Event) => {
    if (this.popup && event?.target !== this.popup) this.fit(this.box.nativeElement, this.popup);
  };
  private room = 0;
  private needed = 0;
  private frame = 0;
  @ViewChild('box', { static: true }) private box!: ElementRef<HTMLInputElement>;
  @ViewChild('menu') set menu(ref: ElementRef<HTMLElement> | undefined) {
    this.popup = ref?.nativeElement;
    if (ref) {
      // The binder pane scrolls independently of the window. Scroll does not bubble.
      document.addEventListener('scroll', this.refit, true);
      this.fit(this.box.nativeElement, ref.nativeElement);
      // The sticky grid clips its children at the binder header on short screens.
      if (ref.nativeElement.isConnected) ref.nativeElement.showPopover();
    } else {
      document.removeEventListener('scroll', this.refit, true);
    }
  }
  @ViewChildren('option') private rows!: QueryList<ElementRef<HTMLButtonElement>>;
  private static nextId = 0;
  readonly id = 'binder-matches-' + ++BinderSearchComponent.nextId;
  readonly cards = input.required<CollectionCardDto[]>();
  readonly query = input.required<string>();
  readonly error = input.required<string>();
  @Output() readonly edited = new EventEmitter<string>();
  readonly open = signal(false);
  readonly active = signal(-1);
  readonly matches = computed(() =>
    this.open() && !this.error() ? binderMatches(this.cards(), this.query()) : [],
  );
  readonly highlighted = computed(() => this.matches()[this.active()] ?? null);

  readonly suggestions = computed(() => {
    const term = this.query().trim().toLowerCase();
    return this.matches().map((card) => {
      const start = card.name.toLowerCase().indexOf(term);
      const end = start + term.length;
      return {
        card,
        before: card.name.slice(0, start),
        match: card.name.slice(start, end),
        after: card.name.slice(end),
      };
    });
  });

  ngAfterViewInit(): void {
    // Observe content boxes so padding changes and font changes both count.
    this.resize.observe(this.box.nativeElement);
    this.resize.observe(this.sizer.nativeElement);
  }

  fit(box: HTMLInputElement, menu: HTMLElement): void {
    const { top, bottom, left, width } = box.getBoundingClientRect();
    const below = window.innerHeight - bottom;
    const above = below < 144 && top > below;
    menu.classList.toggle('above', above);
    menu.style.setProperty('--left', left + 'px');
    menu.style.setProperty('--width', width + 'px');
    // What is left of the screen, short of a page scrollbar and a margin.
    menu.style.setProperty('--available', document.documentElement.clientWidth - left - 8 + 'px');
    menu.style.setProperty('--anchor', (above ? window.innerHeight - top : bottom) + 6 + 'px');
    menu.style.setProperty('--space', Math.max(0, (above ? top : below) - 14) + 'px');
  }

  edit(value: string): void {
    this.active.set(-1);
    this.open.set(!!value.trim());
    this.edited.emit(value);
  }

  /** Focus without opening the list: a box someone was sent to is not one they opened. */
  focus(): void {
    this.box.nativeElement.focus();
    this.open.set(false);
  }

  close(): void {
    cancelAnimationFrame(this.frame);
    this.open.set(false);
    this.active.set(-1);
  }

  pick(card: CardDto): void {
    this.close();
    this.edited.emit(card.name);
  }

  key(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      // Closing an open list spends the key, so the page under it (Select mode) stays.
      if (this.matches().length) event.preventDefault();
      this.close();
    } else if (event.key === 'Enter' && this.query().trim() && this.matches().length) {
      event.preventDefault();
      this.pick(this.highlighted() ?? this.matches()[0]);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      this.open.set(true);
      const count = this.matches().length;
      if (!count) return;
      event.preventDefault();
      const i = this.active();
      this.active.set(event.key === 'ArrowDown' ? (i + 1) % count : i <= 0 ? count - 1 : i - 1);
      // Reopening after Escape creates the option elements in the next render.
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(() => {
        this.rows.get(this.active())?.nativeElement.scrollIntoView({ block: 'nearest' });
      });
    }
  }

  ngOnDestroy(): void {
    document.removeEventListener('scroll', this.refit, true);
    this.resize.disconnect();
    cancelAnimationFrame(this.frame);
  }
}
