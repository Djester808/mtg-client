import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  AfterViewChecked,
  AfterViewInit,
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
  TemplateRef,
  ViewChild,
} from '@angular/core';
import { SetIconComponent } from '../set-icon/set-icon.component';
import { MenuKeysDirective } from '../../shared/menu-keys.directive';
import { placeMenu, PlaceMenuOptions } from '../../shared/menu-placement';
import { navBarBottom, safeAreaBox } from '../../shared/shell-metrics';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { needsReason, NEEDS_CONNECTION_ID } from '../../shared/needs-connection.directive';
import { OfflineNoticeService } from '../../shared/offline-notice.service';

/** The space between a tile's bar and the menu standing on it (the approved design's 6 px). */
const BAR_GAP = 6;

/** One row of a list tile's menu. A danger row (Delete) sits under a divider, in red. */
export interface TileMenuItem {
  id: string;
  label: string;
  /** A Bootstrap Icons class, e.g. `bi-pencil`. */
  icon?: string;
  /**
   * A text mark in the icon's place, hidden from assistive tech, as a finish's ✦ (MtgEngine#637).
   * An empty one keeps the slot, so a row without a mark lines up with the rows that have one.
   */
  glyph?: string;
  /** A set code, drawn as its set symbol in the icon's place. */
  setCode?: string | null;
  danger?: boolean;
  /** What stands at the row's right end: a finish's count, the printing in use. */
  value?: string;
  /** The row's accessible name, when its label and value alone do not say enough. */
  name?: string;
  title?: string;
  /** Set on every row of a one-of-N choice (a radio): whether this is the one in use. */
  checked?: boolean;
  /** A rule over the row. */
  divider?: boolean;
  /** The row leads to another menu: it carries a chevron. */
  opens?: boolean;
  /** Text only: the row says what it says and cannot be picked. */
  plain?: boolean;
  /** The row works with no server, so it stays on while the rest are off. */
  offlineOk?: boolean;
}

/**
 * The menu behind a list tile's ⋮ button: the deck list and the collection list both use
 * it (MtgEngine#181). It is lifted to <body> and placed by `placeMenu`, so neither the
 * tile's `overflow: hidden`, the list's scroller nor a hovered tile's `transform` can clip
 * or move it, and it opens below its trigger or above it, wherever there is room.
 *
 * A card tile's finish bar uses it too (MtgEngine#741): given that `bar`, the menu stands on it,
 * over the card, its rows as tight as the bar's own controls.
 *
 * The caller renders it while its menu is open and removes it on `closed` or `pick`.
 * Picking an item, Escape and Tab all give focus back to the trigger first, so a dialog
 * the pick opens returns focus there, and focus never drops to <body>.
 */
@Component({
  selector: 'app-tile-menu',
  standalone: true,
  imports: [NgFor, NgIf, NgTemplateOutlet, MenuKeysDirective, SetIconComponent, ToBodyDirective],
  template: `<div
    #menu
    class="tile-menu"
    [class.on-bar]="bar"
    role="menu"
    [id]="menuId"
    [attr.aria-label]="label"
    appToBody
    appMenuKeys
    (menuClose)="closeToTrigger()"
    (click)="$event.stopPropagation()"
  >
    <!-- An item writes to the server (MtgEngine#445) unless it says offlineOk. Offline those
         stay in place, off, with the reason in sight for a touch screen; screen readers get it as each item's
         description, so this line is hidden from them. -->
    <p *ngIf="offline() && needsServer" class="menu-note" aria-hidden="true">
      <i class="bi bi-wifi-off" aria-hidden="true"></i>{{ needsConnection }}
    </p>
    <ng-container *ngFor="let item of items; let i = index; trackBy: byId">
      <div
        *ngIf="item.divider || (item.danger && i > 0 && !items[i - 1].danger)"
        class="menu-divider"
        role="separator"
      ></div>
      @if (stepper && item.checked !== undefined) {
        <div class="menu-row" role="group" data-menu-row [attr.aria-label]="item.label">
          <ng-container *ngTemplateOutlet="button"></ng-container>
          <ng-container *ngTemplateOutlet="stepper; context: { $implicit: item.id }"></ng-container>
        </div>
      } @else {
        <ng-container *ngTemplateOutlet="button"></ng-container>
      }
      <ng-template #button>
        <button
          type="button"
          [attr.role]="item.checked === undefined ? 'menuitem' : 'menuitemradio'"
          class="menu-item"
          [class.menu-item-danger]="item.danger"
          [class.is-plain]="item.plain"
          [attr.data-id]="item.id"
          [attr.aria-label]="item.name"
          [attr.aria-checked]="item.checked"
          [attr.aria-disabled]="(offline() && !item.offlineOk) || item.plain || null"
          [attr.aria-describedby]="offline() && !item.offlineOk ? needsConnectionId : null"
          [attr.title]="offline() && !item.offlineOk ? needsConnection : item.title"
          (click)="choose(item)"
        >
          <i *ngIf="item.icon" class="bi" [class]="item.icon" aria-hidden="true"></i
          ><span *ngIf="item.glyph !== undefined" class="menu-glyph" aria-hidden="true">{{
            item.glyph
          }}</span
          ><app-set-icon *ngIf="item.setCode" [setCode]="item.setCode"></app-set-icon
          ><span>{{ item.label }}</span
          ><span
            *ngIf="item.value !== undefined && (!stepper || item.checked === undefined)"
            class="menu-value"
            >{{ item.value
            }}<i *ngIf="item.opens" class="bi bi-chevron-right" aria-hidden="true"></i
          ></span>
        </button>
      </ng-template>
    </ng-container>
  </div>`,
  styleUrls: ['./tile-menu.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TileMenuComponent implements AfterViewInit, AfterViewChecked, OnChanges, OnDestroy {
  /** A tile's bar the menu stands on, in place of the trigger's corner. */
  @Input() bar: HTMLElement | null = null;
  /** The ⋮ button that opened the menu: what it is placed against and where focus returns. */
  @Input({ required: true }) anchor!: HTMLElement;
  @Input({ required: true }) menuId!: string;
  /** The menu's accessible name, e.g. "Options for Goblin Avalanche". */
  @Input({ required: true }) label!: string;
  @Input({ required: true }) items!: readonly TileMenuItem[];
  /** A tall list menu must scroll below the fixed navigation on a short screen. */
  @Input() belowNav = false;
  /** A narrow bar supplies its own count controls for each radio row. */
  @Input() stepper: TemplateRef<{ $implicit: string }> | null = null;
  /** An item was chosen; focus is already back on the trigger. */
  @Output() readonly pick = new EventEmitter<string>();
  /** Escape, Tab, a press outside it or a scroll: the menu should go. */
  @Output() readonly closed = new EventEmitter<void>();

  @ViewChild('menu', { static: true }) private menu!: ElementRef<HTMLElement>;

  /** Where the trigger stood when the menu was placed against it. */
  private placedAt = { top: 0, left: 0 };

  readonly byId = (_: number, item: TileMenuItem): string => item.id;

  /**
   * Off while the server cannot be reached. The items keep focus (aria-disabled, as a menu's
   * disabled items do), so arrow keys still walk them and a reader hears why each is off.
   */
  private readonly notice = inject(OfflineNoticeService);
  readonly offline = this.notice.offline;
  get needsConnection(): string {
    return needsReason(this.notice);
  }
  readonly needsConnectionId = NEEDS_CONNECTION_ID;
  get needsServer(): boolean {
    return this.items.some((item) => !item.offlineOk);
  }

  /** The rows changed, or are new: the menu is placed once it is drawn at its size. */
  private moved = false;

  ngOnChanges(): void {
    this.moved = true;
  }

  ngAfterViewChecked(): void {
    if (!this.moved) return;
    this.moved = false;
    this.place();
  }

  ngAfterViewInit(): void {
    // The menu's keys put focus on the first row; a choice opens on the one in use.
    this.menu.nativeElement
      .querySelector<HTMLElement>('[aria-checked="true"]')
      ?.focus({ preventScroll: true });
    // Capture phase: the list scrolls inside its own pane, and that never reaches window.
    // A fixed menu would stay where it was measured while its tile moved away under it.
    document.addEventListener('scroll', this.onScroll, true);
  }

  ngOnDestroy(): void {
    document.removeEventListener('scroll', this.onScroll, true);
  }

  /**
   * Measured once it is on the page, then written straight to its style: the size it renders
   * at is the size it is placed with, so an upward menu's foot sits exactly over its trigger.
   */
  @HostListener('window:resize') place(): void {
    const el = this.menu.nativeElement;
    const anchorBox = this.anchor.getBoundingClientRect();
    this.placedAt = { top: anchorBox.top, left: anchorBox.left };
    const anchor = this.bar?.getBoundingClientRect() ?? anchorBox;
    const safe = safeAreaBox(document);
    // A menu on a bar stays under the navbar too: it would be drawn beneath it (z-index).
    if (this.belowNav || this.bar) safe.top = Math.max(safe.top, navBarBottom(document));
    // mutation-gate equivalent `""`: placeMenu reads any align but 'start' as 'end'
    const options: PlaceMenuOptions = this.bar
      ? {
          align: 'start',
          gap: BAR_GAP,
          prefer: 'above',
          // A sideways phone has room for the menu on neither side of a tile's bar.
          cover: true,
        }
      : { align: 'end' };

    // Start fresh on resize or a change of count. The printing can wrap at the safe width.
    el.style.maxHeight = '';
    el.style.maxWidth = '';
    el.classList.remove('stack-steps');
    const width = el.offsetWidth;
    const { left, maxWidth } = placeMenu(anchor, { width }, safe, options);
    el.style.left = `${left}px`;
    el.style.maxWidth = `${maxWidth}px`;
    // The finishes share two columns. If they don't fit, every stepper goes below its label.
    if (this.stepper && el.scrollWidth > el.clientWidth) el.classList.add('stack-steps');

    const height = el.offsetHeight;
    const at = placeMenu(anchor, { width, height }, safe, options);
    const limit = height > at.maxHeight ? this.scrollHintHeight(el, at.maxHeight) : at.maxHeight;
    el.style.top = `${at.bottom === null ? at.top : at.bottom - limit}px`;
    el.style.maxHeight = `${limit}px`;
    // It grows from the trigger's corner, whichever side of the trigger it opened on.
    const side = this.bar ? 'left' : 'right';
    el.style.transformOrigin = `${at.bottom === null ? 'top' : 'bottom'} ${side}`;
  }

  /** Leave half a row in sight as a scroll cue. Layout offsets ignore the entry animation. */
  private scrollHintHeight(menu: HTMLElement, room: number): number {
    const rows = menu.querySelectorAll<HTMLElement>(':scope > .menu-item, :scope > .menu-row');
    const borders = menu.offsetHeight - menu.clientHeight;
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i];
      const middle = borders + row.offsetTop + row.offsetHeight / 2;
      if (middle <= room) return middle;
    }
    return room;
  }

  choose(item: TileMenuItem): void {
    // An item that cannot work does nothing: the menu stays open on the reason.
    if ((this.offline() && !item.offlineOk) || item.plain) return;
    this.focusTrigger();
    this.pick.emit(item.id);
  }

  /** Escape and Tab: Escape leaves focus on the trigger; Tab's default then moves on from it. */
  closeToTrigger(): void {
    this.focusTrigger();
    this.closed.emit();
  }

  /** A press anywhere but the menu or its own trigger (the trigger toggles it itself). */
  @HostListener('document:pointerdown', ['$event']) outside(event: PointerEvent): void {
    const target = event.target as Node | null;
    if (this.menu.nativeElement.contains(target) || this.anchor.contains(target)) return;
    this.closed.emit();
  }

  /**
   * A scroll event is delivered a frame after the scroll itself. A list that scrolls its
   * trigger into view just before a tap (Playwright does, and so does a touch scroll's tail)
   * therefore reports the scroll after the menu has opened against the settled position. The
   * menu goes only when the trigger has really moved from where it was placed.
   */
  private readonly onScroll = (event: Event): void => {
    if (this.menu.nativeElement.contains(event.target as Node | null)) return;
    const now = this.anchor.getBoundingClientRect();
    if (Math.abs(now.top - this.placedAt.top) < 1 && Math.abs(now.left - this.placedAt.left) < 1) {
      return;
    }
    this.closed.emit();
  };

  private focusTrigger(): void {
    this.anchor.focus({ preventScroll: true });
  }
}
