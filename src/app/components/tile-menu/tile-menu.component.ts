import { NgFor, NgIf } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  inject,
  Input,
  OnDestroy,
  Output,
  ViewChild,
} from '@angular/core';
import { MenuKeysDirective } from '../../shared/menu-keys.directive';
import { placeMenu } from '../../shared/menu-placement';
import { safeAreaBox } from '../../shared/shell-metrics';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { NEEDS_CONNECTION, NEEDS_CONNECTION_ID } from '../../shared/needs-connection.directive';
import { OfflineNoticeService } from '../../shared/offline-notice.service';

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
  danger?: boolean;
}

/**
 * The menu behind a list tile's ⋮ button: the deck list and the collection list both use
 * it (MtgEngine#181). It is lifted to <body> and placed by `placeMenu`, so neither the
 * tile's `overflow: hidden`, the list's scroller nor a hovered tile's `transform` can clip
 * or move it, and it opens below its trigger or above it, wherever there is room.
 *
 * The caller renders it while its menu is open and removes it on `closed` or `pick`.
 * Picking an item, Escape and Tab all give focus back to the trigger first, so a dialog
 * the pick opens returns focus there, and focus never drops to <body>.
 */
@Component({
  selector: 'app-tile-menu',
  standalone: true,
  imports: [NgFor, NgIf, MenuKeysDirective, ToBodyDirective],
  template: `<div
    #menu
    class="tile-menu"
    role="menu"
    [id]="menuId"
    [attr.aria-label]="label"
    appToBody
    appMenuKeys
    (menuClose)="closeToTrigger()"
    (click)="$event.stopPropagation()"
  >
    <!-- Every item writes to the server (MtgEngine#445). Offline they stay in place, off, with
         the reason in sight for a touch screen; screen readers get it as each item's
         description, so this line is hidden from them. -->
    <p *ngIf="offline()" class="menu-note" aria-hidden="true">
      <i class="bi bi-wifi-off" aria-hidden="true"></i>{{ needsConnection }}
    </p>
    <ng-container *ngFor="let item of items; let i = index; trackBy: byId">
      <div
        *ngIf="item.danger && i > 0 && !items[i - 1].danger"
        class="menu-divider"
        role="separator"
      ></div>
      <button
        type="button"
        role="menuitem"
        class="menu-item"
        [class.menu-item-danger]="item.danger"
        [attr.aria-disabled]="offline() || null"
        [attr.aria-describedby]="offline() ? needsConnectionId : null"
        [attr.title]="offline() ? needsConnection : null"
        (click)="choose(item)"
      >
        <i *ngIf="item.icon" class="bi" [class]="item.icon" aria-hidden="true"></i
        ><span *ngIf="item.glyph !== undefined" class="menu-glyph" aria-hidden="true">{{
          item.glyph
        }}</span
        >{{ item.label }}
      </button>
    </ng-container>
  </div>`,
  styleUrls: ['./tile-menu.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TileMenuComponent implements AfterViewInit, OnDestroy {
  /** The ⋮ button that opened the menu: what it is placed against and where focus returns. */
  @Input({ required: true }) anchor!: HTMLElement;
  @Input({ required: true }) menuId!: string;
  /** The menu's accessible name, e.g. "Options for Goblin Avalanche". */
  @Input({ required: true }) label!: string;
  @Input({ required: true }) items!: readonly TileMenuItem[];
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
  readonly offline = inject(OfflineNoticeService).offline;
  readonly needsConnection = NEEDS_CONNECTION;
  readonly needsConnectionId = NEEDS_CONNECTION_ID;

  ngAfterViewInit(): void {
    this.place();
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
    const at = placeMenu(
      anchorBox,
      { width: el.offsetWidth, height: el.offsetHeight },
      safeAreaBox(document),
      // mutation-gate equivalent `""`: placeMenu reads any align but 'start' as 'end'
      { align: 'end' },
    );
    el.style.left = `${at.left}px`;
    el.style.top = `${at.top}px`;
    el.style.maxHeight = `${at.maxHeight}px`;
    el.style.maxWidth = `${at.maxWidth}px`;
    // It grows from the trigger's corner, whichever side of the trigger it opened on.
    el.style.transformOrigin = at.bottom === null ? 'top right' : 'bottom right';
  }

  choose(item: TileMenuItem): void {
    // An item that cannot work does nothing: the menu stays open on the reason.
    if (this.offline()) return;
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
