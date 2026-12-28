import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { enterLayer } from '../../shared/layer-motion';
import {
  Component,
  Input,
  Output,
  EventEmitter,
  ElementRef,
  HostListener,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  OnDestroy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { SetIconComponent } from '../set-icon/set-icon.component';
import { safeAreaBox } from '../../shared/shell-metrics';
import { placeMenu } from '../../shared/menu-placement';

/** The tallest the menu grows before it scrolls: `.app-menu`'s max-height in global.scss. */
const MENU_MAX_H = 300;

export interface SelectMenuOption {
  value: string;
  label: string;
  title?: string;
  /** Set code to draw a set symbol beside the label (printing/set pickers). */
  iconCode?: string | null;
  /** A shorter label for the closed button, when the menu's label carries more than fits. */
  buttonLabel?: string;
  /** A quieter word before the closed button's label, e.g. "To" in "To Main". */
  buttonPrefix?: string;
}

/**
 * Drop-in replacement for a native <select>: same contract (options, value, change),
 * but the popup is an app-styled menu instead of unstylable system chrome. The open
 * state lives here, so parents re-rendering (async option loads, change detection)
 * never snap the menu shut — the reason some selects used to stay native.
 *
 * The menu is position: fixed, measured from the button when it opens, so it escapes
 * overflow-clipping containers (scrolling result lists, card grids).
 */
@Component({
  selector: 'app-select-menu',
  standalone: true,
  imports: [CommonModule, SetIconComponent, DialogFocusDirective],
  template: `
    <button
      type="button"
      class="asm-btn"
      role="combobox"
      [class.has-error]="hasError"
      [class.is-open]="open"
      [disabled]="disabled"
      [title]="selected?.title ?? selected?.label ?? placeholder"
      [attr.aria-label]="ariaLabel ? ariaLabel + ': ' + (selected?.label ?? placeholder) : null"
      [attr.aria-haspopup]="sheetTitle ? 'dialog' : 'listbox'"
      [attr.aria-expanded]="open"
      [attr.aria-controls]="open ? id : null"
      [attr.aria-activedescendant]="
        open && !sheetTitle && activeIdx >= 0 ? id + '-' + activeIdx : null
      "
      (click)="toggle($event)"
    >
      <app-set-icon
        *ngIf="selected?.iconCode as code"
        [setCode]="code"
        [setName]="selected?.title"
      ></app-set-icon>
      <span class="asm-label" [class.is-placeholder]="!selected">
        @if (selected?.buttonPrefix; as prefix) {
          <span class="asm-prefix">{{ prefix }}</span
          >&ngsp;
        }
        {{ selected?.buttonLabel ?? selected?.label ?? placeholder }}</span
      >
      <i class="bi bi-chevron-down asm-chev" [class.is-open]="open"></i>
    </button>

    <!-- A listbox the trigger keeps focus over: the arrows move aria-activedescendant, so a
         screen reader reads each option as it is reached, and the options are never tab stops. -->
    <div
      class="app-menu asm-menu"
      *ngIf="open && !sheetTitle"
      role="listbox"
      [id]="id"
      [attr.aria-label]="ariaLabel"
      [style.left.px]="menuX"
      [style.top.px]="menuY"
      [style.minWidth.px]="menuW"
      [style.maxWidth.px]="menuMaxW"
      [style.maxHeight.px]="menuMaxH"
    >
      <ng-container *ngTemplateOutlet="choices" />
    </div>
    @if (open && sheetTitle) {
      <div class="asm-shade" (click)="toggle($event)">
        <section
          appDialogFocus="sheet"
          role="dialog"
          aria-modal="true"
          [attr.aria-label]="sheetTitle"
          (click)="$event.stopPropagation()"
        >
          <header>
            {{ sheetTitle
            }}<button class="asm-close" type="button" aria-label="Close" (click)="dismiss()">
              <i class="bi bi-x-lg" aria-hidden="true"></i>
            </button>
          </header>
          <div
            role="listbox"
            [id]="id"
            [attr.aria-label]="ariaLabel"
            tabindex="0"
            autofocus
            [attr.aria-activedescendant]="activeIdx >= 0 ? id + '-' + activeIdx : null"
          >
            <ng-container *ngTemplateOutlet="choices" />
          </div>
        </section>
      </div>
    }
    <ng-template #choices>
      <button
        type="button"
        class="app-menu-item"
        *ngFor="let o of options; let i = index"
        role="option"
        tabindex="-1"
        [id]="id + '-' + i"
        [attr.aria-selected]="o.value === value"
        [class.is-active]="o.value === value"
        [class.is-key-active]="i === activeIdx"
        [title]="o.title ?? o.label"
        (click)="pick(o, $event)"
      >
        <app-set-icon
          *ngIf="o.iconCode as code"
          [setCode]="code"
          [setName]="o.title"
        ></app-set-icon>
        {{ o.label }}
      </button>
      <div class="app-menu-empty" *ngIf="options.length === 0">{{ emptyLabel }}</div>
    </ng-template>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        min-width: 0;
      }
      .asm-btn {
        display: flex;
        align-items: center;
        gap: 6px;
        width: 100%;
        min-width: 0;
        background: var(--bg-surface);
        border: 1px solid var(--border-subtle);
        border-radius: 6px;
        color: var(--text-secondary);
        cursor: pointer;
        /* The app's 12 px type floor (MtgEngine#410). */
        font-size: calc(12px * var(--text-scale, 1));
        font-weight: 600;
        padding: 5px 8px;
        transition:
          border-color 0.15s,
          color 0.15s;
      }
      .asm-btn:hover:not(:disabled),
      .asm-btn.is-open {
        border-color: var(--border-lit);
        color: var(--text-primary);
      }
      .asm-btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .asm-btn.has-error {
        border-color: #f87171;
      }
      .asm-label {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        /* Centred to match the plain-text label that replaces this control when there is
           only one option — otherwise the set appears to jump sideways from tile to tile
           depending on whether a choice exists. */
        text-align: center;
      }
      .asm-label.is-placeholder {
        color: var(--text-dim);
      }
      .asm-chev {
        font-size: calc(9px * var(--text-scale, 1));
        flex-shrink: 0;
        transition: transform 0.15s;
      }
      .asm-chev.is-open {
        transform: rotate(180deg);
      }
      .asm-menu {
        position: fixed;
      }
      /* Only the items rendered by this menu — scoped, so the global .app-menu-item
         used elsewhere keeps its own layout. Needed so a set symbol sits on the
         text baseline instead of pushing the label onto its own line. */
      .app-menu-item {
        display: flex;
        min-height: var(--ctl-h);
        align-items: center;
        gap: 6px;
        /* The menu stops at the screen edge (maxWidth below); a longer label wraps rather
           than running off a phone. */
        white-space: normal;
        overflow-wrap: anywhere;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SelectMenuComponent implements OnDestroy {
  private leave?: () => void;
  /** A short list presented in a phone sheet instead of an anchored popup. */
  @Input() sheetTitle: string | null = null;
  @Input() options: SelectMenuOption[] = [];
  @Input() value: string | null = null;
  @Input() placeholder = 'Select';
  @Input() emptyLabel = 'Loading…';
  @Input() disabled = false;
  @Input() hasError = false;
  /** What the select chooses ("Language"); the button is then named "Language: English". */
  @Input() ariaLabel: string | null = null;

  @Output() valueChange = new EventEmitter<string>();
  /** Fires when the menu opens — lazy option loaders (printings) hook this. */
  @Output() opened = new EventEmitter<void>();

  open = false;
  private openedAt!: DOMRect;
  menuX = 0;
  menuY = 0;
  menuW = 0;
  /** From the menu's left edge to the safe area's right edge, as `placeMenu` gives it. */
  menuMaxW = 0;
  menuMaxH = MENU_MAX_H;
  /** Keyboard-highlighted option index while the menu is open. */
  activeIdx = -1;
  /** The listbox's element id; option i is `${id}-${i}`, for aria-activedescendant. */
  readonly id = `asm-${++SelectMenuComponent.count}`;
  private static count = 0;
  /** Type-ahead: the letters typed in quick succession, and when the last one came. */
  private typed = '';
  private typedAt = 0;

  /**
   * The single open menu app-wide. Button clicks stop propagation (they must not
   * trigger row-level click handlers underneath), which also means other instances'
   * document-click closers never fire — so opening one closes the previous explicitly.
   */
  private static openInstance: SelectMenuComponent | null = null;

  constructor(
    private host: ElementRef<HTMLElement>,
    private cdr: ChangeDetectorRef,
  ) {}

  get selected(): SelectMenuOption | null {
    return this.options.find((o) => o.value === this.value) ?? null;
  }

  toggle(e: Event): void {
    e.stopPropagation();
    if (this.disabled) return;
    if (this.open) this.close();
    else this.openMenu();
  }

  private openMenu(): void {
    SelectMenuComponent.openInstance?.closeAndRefresh();
    const btn = this.host.nativeElement.querySelector('.asm-btn');
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    this.openedAt = r;
    this.menuW = Math.max(r.width, 120);
    // Its height is not known until it renders; it is placed again at that height below.
    this.place();
    this.activeIdx = this.options.findIndex((o) => o.value === this.value);
    this.open = true;
    // Render the menu now, then lift it out of the grid. position: fixed is only relative
    // to the viewport while no ancestor establishes a containing block for it, and the
    // collection grid's .card-bottom has a transform *and* a backdrop-filter — either is
    // enough. Left in place there, the menu was laid out against that box and landed
    // 161px below the bottom of the screen: open, populated, and entirely invisible.
    this.cdr.detectChanges();
    if (this.sheetTitle) {
      SelectMenuComponent.openInstance = this;
      this.opened.emit();
      return;
    }
    this.liftMenu();
    this.placeAtRenderedHeight();
    if (this.movedMenu) this.leave = enterLayer(this.movedMenu, 'menu');
    SelectMenuComponent.openInstance = this;
    // Capture-phase: inner containers (scrolling lists) don't bubble scroll to window,
    // and a fixed-position menu strands wherever it was measured — close instead.
    document.addEventListener('scroll', this.closeOnScroll, true);
    this.opened.emit();
  }

  /**
   * Viewport coordinates rely on lifting to body or the browser's top layer. Left in the
   * template it would be laid out against any ancestor that establishes a containing block for
   * position: fixed (a transform or backdrop-filter is enough). Clamped to the safe area, not
   * the viewport, whose edge on a notched phone is under the glass, a rounded corner or the
   * home indicator.
   */
  private place(height?: number): void {
    const at = placeMenu(this.openedAt, { width: this.menuW, height }, safeAreaBox(document));
    this.menuX = at.left;
    this.menuY = at.top;
    this.menuMaxW = at.maxWidth;
    this.menuMaxH = Math.min(MENU_MAX_H, at.maxHeight);
  }

  /**
   * Places the rendered menu at its real height. A guess from the option count and the control
   * height was short once text was scaled or a label wrapped: it left the last option cut off
   * below the screen with room above (a six-option menu at 200% text).
   */
  private placeAtRenderedHeight(): void {
    const menu = this.movedMenu;
    // mutation-gate equivalent `if (false) return;`: openMenu renders and lifts the menu just before
    if (!menu) return;
    const height = Math.min(MENU_MAX_H, menu.scrollHeight + menu.offsetHeight - menu.clientHeight);
    this.place(height);
    this.cdr.detectChanges();
  }

  pick(o: SelectMenuOption, e: Event): void {
    e.stopPropagation();
    this.choose(o);
  }

  /** Closes on a choice and hands focus back to the trigger, as a native <select> does. */
  private choose(o: SelectMenuOption): void {
    this.close();
    this.focusTrigger();
    if (o.value !== this.value) this.valueChange.emit(o.value);
  }

  private focusTrigger(): void {
    this.host.nativeElement.querySelector<HTMLElement>('.asm-btn')?.focus({ preventScroll: true });
  }

  /** The lifted menu node and the slot to put it back into. */
  private movedMenu: HTMLElement | null = null;
  private menuHome: Node | null = null;

  private liftMenu(): void {
    const menu = this.host.nativeElement.querySelector('.asm-menu') as HTMLElement | null;
    if (!menu?.parentNode) return;
    this.movedMenu = menu;
    this.menuHome = menu.parentNode;
    // On <body> the menu leaves its opener's stacking context, so a picker inside a modal
    // (the CSV import sheet, at 1450) opened its menu *under* the modal. It takes the layer
    // of the highest layered ancestor instead, one above it. It only ever rises: on the page
    // the global .app-menu layer ($z-drawer in styles/_layers.scss) still applies, read from
    // the stylesheet so the two cannot drift apart.
    const layer = SelectMenuComponent.layerOf(this.host.nativeElement);
    // The *ngIf'd menu is new on every open, so it carries no inline layer from a last one.
    const own = parseInt(getComputedStyle(menu).zIndex, 10);
    // mutation-gate equivalent `true`: a null layer compares as 0, never >= the page menu layer.
    // mutation-gate equivalent `"Stryker was here!"`: the browser drops an invalid z-index, as ''.
    menu.style.zIndex = layer !== null && layer >= own ? String(layer + 1) : '';
    // Keep options in the focus trap. The top layer escapes clipping and transforms
    // without leaving the dialog. Manual dismissal keeps Escape with our key handler.
    const dialog = this.host.nativeElement.closest('[popover], [aria-modal="true"]');
    (dialog ?? document.body).appendChild(menu);
    if (dialog && menu.showPopover) {
      menu.popover = 'manual';
      menu.style.right = 'auto';
      menu.style.bottom = 'auto';
      menu.style.margin = '0';
      menu.showPopover();
    }
  }

  /** The highest z-index among the positioned ancestors of `el`, or null when none sets one. */
  static layerOf(el: HTMLElement): number | null {
    let layer: number | null = null;
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const style = getComputedStyle(e);
      const z = parseInt(style.zIndex, 10);
      if (style.position !== 'static' && Number.isFinite(z)) layer = Math.max(layer ?? z, z);
    }
    return layer;
  }

  /**
   * Put it back before Angular's *ngIf tears it down — the view still expects to remove
   * the node from its original parent, and leaving it on <body> orphans it there.
   */
  private restoreMenu(): void {
    if (this.movedMenu && this.menuHome) this.menuHome.appendChild(this.movedMenu);
    this.movedMenu = null;
    this.menuHome = null;
  }

  private close(): void {
    this.leave?.();
    this.leave = undefined;
    this.restoreMenu();
    this.typed = '';
    this.open = false;
    if (SelectMenuComponent.openInstance === this) SelectMenuComponent.openInstance = null;
    document.removeEventListener('scroll', this.closeOnScroll, true);
  }

  private closeAndRefresh(): void {
    this.close();
    this.cdr.markForCheck();
  }

  private closeOnScroll = (e: Event) => {
    // Scrolling the option list itself must not dismiss the menu.
    if (e.target instanceof Node && this.ownsNode(e.target)) return;
    // The browser can deliver the scroll that revealed this button *after* it opens.
    // A fixed menu is still anchored if the trigger hasn't moved since measurement. The page's
    // own scroll event targets the Document, not an Element, and arrives late the same way.
    const target = e.target;
    if (
      target instanceof Document ||
      (target instanceof Element && target.contains(this.host.nativeElement))
    ) {
      const now = this.host.nativeElement.querySelector('.asm-btn')?.getBoundingClientRect();
      if (now?.top === this.openedAt.top && now.left === this.openedAt.left) return;
    }
    if (this.open) this.closeAndRefresh();
  };

  ngOnDestroy(): void {
    // Otherwise a menu open at teardown is stranded on <body> forever.
    this.leave?.();
    this.movedMenu?.remove();
    this.movedMenu = null;
    if (SelectMenuComponent.openInstance === this) SelectMenuComponent.openInstance = null;
    document.removeEventListener('scroll', this.closeOnScroll, true);
  }

  /** True for the button and for the menu, wherever the menu is currently parented. */
  private ownsNode(n: Node | null): boolean {
    if (!n) return false;
    return this.host.nativeElement.contains(n) || !!this.movedMenu?.contains(n);
  }

  @HostListener('document:click', ['$event'])
  onDocClick(e: MouseEvent): void {
    if (this.open && !this.ownsNode(e.target as Node)) {
      this.closeAndRefresh();
    }
  }

  /**
   * True while any select menu is open. A dialog that closes on Escape asks this first: the
   * menu is the innermost layer, so Escape closes the menu and leaves the dialog open.
   */
  static isAnyOpen(): boolean {
    return SelectMenuComponent.openInstance !== null;
  }

  /** Marks the Escape handled, so a dialog that hears it after the menu closed leaves it be. */
  @HostListener('document:keydown.escape', ['$event'])
  onEscape(e: Event): void {
    if (!this.open) return;
    e.preventDefault();
    this.dismiss();
  }

  dismiss(): void {
    this.closeAndRefresh();
    this.focusTrigger();
  }

  @HostListener('window:resize')
  onResize(): void {
    if (this.open) this.closeAndRefresh();
  }

  // In a sheet the focus trap owns Tab, and the Close button handles its own keys.
  private sheetOwnsKey(e: KeyboardEvent) {
    return this.sheetTitle && (e.key === 'Tab' || (e.target as Element).closest('.asm-close'));
  }

  /**
   * Keyboard support the native <select> had: the arrows, Home and End move the highlight,
   * typing jumps to the next option starting with the letters typed, Enter picks.
   */
  @HostListener('keydown', ['$event'])
  onKeydown(e: KeyboardEvent): void {
    if (this.disabled) return;
    if (!this.open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.openMenu();
      }
      return;
    }
    if (this.sheetOwnsKey(e)) return;
    if (e.key === 'Tab') {
      this.closeAndRefresh();
      return;
    }
    const last = this.options.length - 1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      this.highlight(Math.min(last, Math.max(0, this.activeIdx + step)));
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      this.highlight(e.key === 'Home' ? 0 : last);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const o = this.options[this.activeIdx];
      if (o) this.choose(o);
    } else if (/^\S$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      this.typeAhead(e);
    }
  }

  private highlight(i: number): void {
    this.activeIdx = i;
    // While open the menu is parked on <body> (or its popover), not under the host.
    const menu =
      this.movedMenu ?? this.host.nativeElement.querySelector<HTMLElement>('[role=listbox]');
    // mutation-gate equivalent `menu.querySelectorAll`: highlight runs only while open, when the menu is parked
    const item = menu?.querySelectorAll<HTMLElement>('.app-menu-item')[i];
    if (!menu || !item) return;
    // Scroll the option list alone. scrollIntoView also scrolls every scrolling ancestor, and a
    // menu parked in a popover (the View panel) scrolled that panel too while its opening
    // transform made it the menu's containing block. The trigger moved and the menu closed
    // under the next key (MtgEngine#470). Layout offsets, not client rects: the menu's own
    // opening motion scales it, and a scaled rect is not a scrollTop.
    const bottom = item.offsetTop + item.offsetHeight - menu.clientHeight;
    // mutation-gate equivalent `item.offsetTop <= menu.scrollTop`: at equality it sets the same scrollTop
    if (item.offsetTop < menu.scrollTop) menu.scrollTop = item.offsetTop;
    // mutation-gate equivalent `bottom >= menu.scrollTop`: at equality it sets the same scrollTop
    else if (bottom > menu.scrollTop) menu.scrollTop = bottom;
  }

  /**
   * Letters typed within a second of each other build one prefix ("ge" finds German); a
   * single letter repeated steps through the options that start with it, from the next one on.
   */
  private typeAhead(e: KeyboardEvent): void {
    e.preventDefault();
    const now = e.timeStamp;
    this.typed = now - this.typedAt < 1000 ? this.typed + e.key.toLowerCase() : e.key.toLowerCase();
    this.typedAt = now;
    const repeat = this.typed.length > 1 && [...this.typed].every((c) => c === this.typed[0]);
    const prefix = repeat ? this.typed[0] : this.typed;
    const n = this.options.length;
    // A new prefix may still match the highlighted option; a repeated letter moves past it.
    const from = prefix.length > 1 ? this.activeIdx : this.activeIdx + 1;
    for (let k = 0; k < n; k++) {
      const i = (((from + k) % n) + n) % n;
      if (this.options[i].label.toLowerCase().startsWith(prefix)) {
        this.highlight(i);
        return;
      }
    }
  }
}
