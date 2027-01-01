import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { BreakpointsService, PHONE_QUERY } from '../../shared/breakpoints.service';
import { BackEntry } from '../../shared/back-entry';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { enterLayer } from '../../shared/layer-motion';
import {
  Component,
  inject,
  forwardRef,
  Input,
  Output,
  EventEmitter,
  ElementRef,
  ViewChild,
  HostListener,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  OnDestroy,
  NgZone,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { SetIconComponent } from '../set-icon/set-icon.component';
import { navBarBottom, safeAreaBox } from '../../shared/shell-metrics';
import { placeMenu } from '../../shared/menu-placement';
import { ScrollEdgesDirective } from '../../directives/scroll-edges.directive';
import type { SelectMenuOption } from '../../models/select-menu-option';

export type { SelectMenuOption };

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
  imports: [CommonModule, SetIconComponent, DialogFocusDirective, ScrollEdgesDirective],
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => SelectMenuComponent), multi: true },
  ],
  templateUrl: './select-menu.component.html',
  styleUrls: ['./select-menu.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SelectMenuComponent implements OnDestroy, ControlValueAccessor {
  private leave?: () => void;
  /** Reserve the largest plain choice so changing a filter never reflows its neighbors. */
  @Input() fitOptions = false;
  @Input() options: SelectMenuOption[] = [];
  @Input() value: string | null = null;
  @Input() placeholder = 'Select';
  @Input() emptyLabel = 'No options';
  @Input() emptyAction = '';
  @Input() loading = false;
  @Input() failed = '';
  @Input() error = '';
  @Input() disabledReason = '';
  /** A host that also creates choices owns its filtering and commits asynchronously. */
  @Input() customFind = '';
  /** What a host's own list holds ("Tags"): names it and its close button. */
  @Input() listName = '';
  /** What the button shows when the options on show do not hold the value (a typed tag). */
  @Input() chosen?: SelectMenuOption;
  @Input() busy = false;
  private paused = false;
  /** A child dialog can close before its sibling view has been checked. Reveal the
   * live field before focus returns, even if the dialog's opener disappeared. */
  @Input() set suspended(hidden: boolean) {
    this.paused = hidden;
    if (!this.movedMenu) return;
    this.movedMenu.style.visibility = hidden ? 'hidden' : '';
    // mutation-gate equivalent `true`: the menu is hidden by then, and a hidden field takes no focus
    if (!hidden) this.movedMenu.querySelector('input')?.focus({ preventScroll: true });
  }
  @Output() searched = new EventEmitter<string>();
  @Output() suspendedBack = new EventEmitter<void>();
  @Output() dismissed = new EventEmitter<void>();
  @Output() action = new EventEmitter<void>();
  readonly phone = inject(BreakpointsService).isPhone;
  readonly touch = inject(BreakpointsService).isTouch;
  private readonly zone = inject(NgZone);
  keyboardInset = 0;
  // mutation-gate equivalent `true`: openMenu sets sheet before anything reads it
  sheet = false;
  // mutation-gate equivalent `true`: openMenu clears keys before the list that reads it is drawn
  keys = false;
  // mutation-gate equivalent `"Stryker was here!"`: openMenu clears the query before rows are read
  query = '';
  private filtered?: { options: SelectMenuOption[]; query: string; rows: SelectMenuOption[] };
  get rows() {
    if (this.loading || this.failed) return [];
    if (!this.query || this.customFind) return this.options;
    if (this.filtered?.options !== this.options || this.filtered.query !== this.query) {
      const q = this.query.trim().toLowerCase();
      this.filtered = {
        options: this.options,
        query: this.query,
        rows: this.options.filter(
          (o) => o.label.toLowerCase().includes(q) || o.title?.toLowerCase().includes(q),
        ),
      };
    }
    return this.filtered.rows;
  }
  get title() {
    return this.ariaLabel || this.placeholder;
  }
  get message() {
    return this.disabled ? this.disabledReason : this.error;
  }
  filter(text: string) {
    // A list above its button would carry the find field down when a host's rows go.
    // Hold its height (computed, not the rounded offsetHeight) before the host hears.
    if (this.customFind && !this.sheet && this.movedMenu?.style.top === 'auto') {
      const panel = this.movedMenu.querySelector('section')!;
      panel.style.minHeight = getComputedStyle(panel).height;
    }
    this.query = text;
    this.activeIdx = -1;
    this.keys = false;
    this.searched.emit(text);
    const list = this.movedMenu?.querySelector('.choices');
    if (list) list.scrollTop = 0;
  }

  private changed?: (value: string) => void;
  touched: () => void = () => {};
  registerOnChange(fn: (value: string) => void) {
    this.changed = fn;
  }
  registerOnTouched(fn: () => void) {
    this.touched = fn;
  }
  writeValue(value: string | null) {
    this.value = value;
    this.cdr.markForCheck();
  }
  setDisabledState(off: boolean) {
    this.disabled = off;
    if (off && this.open) this.close();
    this.cdr.markForCheck();
  }

  @Input() disabled = false;
  @Input() hasError = false;
  /** What the select chooses ("Language"); the button is then named "Language: English". */
  @Input() ariaLabel: string | null = null;

  @Output() valueChange = new EventEmitter<string>();
  /** Fires when the menu opens — lazy option loaders (printings) hook this. */
  @Output() opened = new EventEmitter<void>();

  open = false;
  private openingWidth = 0;
  private openedAt!: DOMRect;
  private observer?: ResizeObserver;
  private boxObserver?: ResizeObserver;
  /** A find list's button keeps the choice it opened with: new text would move it. */
  private held?: SelectMenuOption | null;
  /** Keyboard-highlighted option index while the menu is open. */
  activeIdx = -1;
  /** The listbox's element id; option i is `${id}-${i}`, for aria-activedescendant. */
  readonly id = `asm-${++SelectMenuComponent.count}`;
  private static count = 0;
  private readonly entry = new BackEntry('dropdown', this.id);
  /** Type-ahead: the letters typed in quick succession, and when the last one came. */
  private typed = '';
  private typedAt = 0;

  /** Keyboard opens and programmatic opens also replace the previous menu. */
  private static openInstance: SelectMenuComponent | null = null;

  private labelObserver?: ResizeObserver;

  /** CSS cannot tell that words wrapped, so the label's height says it. */
  @ViewChild('label') set label(ref: ElementRef<HTMLElement> | undefined) {
    this.labelObserver?.disconnect();
    const label = ref?.nativeElement;
    if (!label) return;
    this.labelObserver = new ResizeObserver(() => {
      const line = parseFloat(getComputedStyle(label).lineHeight);
      label.parentElement!.classList.toggle('is-wrapped', label.offsetHeight > line * 1.5);
    });
    this.labelObserver.observe(label);
  }

  constructor(
    private host: ElementRef<HTMLElement>,
    private cdr: ChangeDetectorRef,
  ) {}

  get selected(): SelectMenuOption | null {
    if (this.open && this.held !== undefined) return this.held;
    return this.options.find((o) => o.value === this.value) ?? this.chosen ?? null;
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
    this.openingWidth = window.innerWidth;
    this.openedAt = btn.getBoundingClientRect();
    this.sheet = this.phone();
    this.keys = false;
    this.query = '';
    this.activeIdx = this.customFind ? -1 : this.rows.findIndex((o) => o.value === this.value);
    this.held = this.customFind ? this.selected : undefined;
    this.open = true;
    // Render the menu now, then lift it out of the grid. position: fixed is only relative
    // to the viewport while no ancestor establishes a containing block for it, and the
    // collection grid's .card-bottom has a transform *and* a backdrop-filter — either is
    // enough. Left in place there, the menu was laid out against that box and landed
    // 161px below the bottom of the screen: open, populated, and entirely invisible.
    this.cdr.detectChanges();
    this.liftMenu();
    const menu = this.movedMenu;
    if (menu) {
      if (this.sheet) {
        // Keep Android Back on this sheet without changing the Angular route.
        this.entry.push();
        const panel = menu.querySelector('section')!;
        if (panel.querySelector('input'))
          panel.style.setProperty('--opening-height', panel.offsetHeight + 'px');
        window.visualViewport?.addEventListener('resize', this.viewportChanged);
        window.visualViewport?.addEventListener('scroll', this.viewportChanged);
        this.viewportChanged();
        this.leave = enterLayer(panel, 'sheet');
        menu.querySelector('button')?.focus({ preventScroll: true });
      } else {
        this.place(menu);
        this.leave = enterLayer(menu, 'menu');
        if (!this.touch()) menu.querySelector('input')?.focus({ preventScroll: true });
      }
      this.highlight(this.activeIdx);
    }
    SelectMenuComponent.openInstance = this;
    // Capture-phase: inner containers (scrolling lists) don't bubble scroll to window,
    // and a fixed-position menu strands wherever it was measured — close instead.
    document.addEventListener('scroll', this.closeOnScroll, true);
    document.addEventListener('click', this.onDocClick, true);
    if (this.customFind && !this.sheet) this.followBoxChanges();
    if (menu && !this.sheet) this.followOpening(menu, btn);
    this.opened.emit();
  }

  /**
   * The press can land while a panel round the button is still opening: its entrance moves the
   * button under the list (MtgEngine#1198). Until it ends, where the button is says nothing
   * about a scroll, so keep what was scrolled instead, and place the list again at the end.
   */
  private followOpening(menu: HTMLElement, btn: Element): void {
    const host = this.host.nativeElement;
    const moving = document.getAnimations().filter((a) => {
      const effect = a.effect as KeyframeEffect;
      return effect.target?.contains(host) && effect.getComputedTiming().endTime !== Infinity;
    });
    if (!moving.length) return;
    const offsets = new Map<Element, string>();
    for (let el: Element | null = host; el; el = el.parentElement)
      offsets.set(el, `${el.scrollLeft} ${el.scrollTop}`);
    this.openingScrolls = offsets;
    // A panel closed again cancels its entrance; that counts as ended.
    void Promise.allSettled(moving.map((a) => a.finished)).then(() => {
      if (this.movedMenu !== menu) return;
      this.openingScrolls = undefined;
      this.openedAt = btn.getBoundingClientRect();
      const list = menu.querySelector('.choices')!;
      const at = list.scrollTop;
      this.place(menu);
      list.scrollTop = at;
    });
  }
  /** What round the button was scrolled to, while a panel round it is still opening. */
  private openingScrolls?: Map<Element, string>;

  /**
   * Viewport coordinates rely on lifting to body or the browser's top layer. Left in the
   * template it would be laid out against any ancestor that establishes a containing block for
   * position: fixed (a transform or backdrop-filter is enough). Clamped to the safe area, not
   * the viewport, whose edge on a notched phone is under the glass, a rounded corner or the
   * home indicator.
   */
  private place(menu: HTMLElement): void {
    // It runs again after a window resize, so drop the last placement before measuring.
    this.observer?.disconnect();
    Object.assign(menu.style, { top: '', bottom: 'auto', maxHeight: '', transformOrigin: '' });
    const safe = safeAreaBox(document);
    // A dialog owns its lifted list. Only body-level lists below the fixed bar lose that space.
    const bar = menu.parentElement === document.body && document.querySelector('.top-bar');
    if (bar && Number(getComputedStyle(menu).zIndex) < Number(getComputedStyle(bar).zIndex))
      safe.top = Math.max(safe.top, navBarBottom(document));
    const limit = safe.right - safe.left - 16;
    menu.style.maxWidth = limit + 'px';
    menu.style.minWidth = Math.min(this.openedAt.width, limit) + 'px';
    let height = menu.offsetHeight;
    if (this.customFind || !this.rows.length) {
      // Allow for the full scroll area, Find, its two 4px margins and the 10px list frame,
      // less the two 1px margins that hide the scroll area's edge lines.
      const list = getComputedStyle(menu.querySelector('.choices')!);
      const full = parseFloat(list.maxHeight) + parseFloat(list.getPropertyValue('--ctl-h')) + 16;
      height = Math.max(height, full);
    }
    const position = () => {
      // Keep the width reached when async rows arrive, even after filtering.
      menu.style.minWidth = getComputedStyle(menu).width;
      const size = { width: menu.offsetWidth, height };
      return placeMenu(this.openedAt, size, safe, { gap: 6 });
    };
    const at = position();
    menu.style.left = at.left + 'px';
    // A bottom-pinned list can grow as asynchronous options arrive.
    menu.style.maxHeight = (at.bottom === null ? at.maxHeight : at.bottom - safe.top - 8) + 'px';
    if (at.bottom === null) menu.style.top = at.top + 'px';
    else {
      menu.style.top = 'auto';
      menu.style.bottom = document.documentElement.clientHeight - at.bottom + 'px';
      menu.style.transformOrigin = 'bottom center';
    }
    // Async choices may widen the list. Adjust only its horizontal position.
    this.observer = new ResizeObserver(() => {
      menu.style.left = position().left + 'px';
    });
    this.observer.observe(menu);
  }

  private viewportChanged = () => {
    const viewport = window.visualViewport;
    const inset = viewport
      ? Math.max(0, innerHeight - viewport.height * viewport.scale - viewport.offsetTop)
      : 0;
    if (inset !== this.keyboardInset)
      this.zone.run(() => {
        this.keyboardInset = inset;
        this.cdr.markForCheck();
      });
  };

  dismiss() {
    if (!this.open) return;
    this.closeAndRefresh();
    this.host.nativeElement.querySelector<HTMLElement>('.asm-btn')?.focus({ preventScroll: true });
  }

  @HostListener('window:popstate')
  back() {
    if (!this.open || !this.sheet) return;
    if (this.paused) {
      // Back consumed the sheet's entry while its child was on top. Keep the sheet for the next Back.
      this.entry.push();
      this.suspendedBack.emit();
    } else this.dismiss();
  }

  pick(o: SelectMenuOption, e: Event): void {
    e.stopPropagation();
    this.choose(o);
  }

  /** Closes on a choice and hands focus back to the trigger, as a native <select> does. */
  private choose(o: SelectMenuOption): void {
    if (this.customFind) return this.valueChange.emit(o.value);
    if (o.value === this.value) return this.dismiss();
    this.dismissThen(() => {
      // ngModel does not call writeValue for a change that originated here.
      if (this.changed) {
        this.value = o.value;
        this.changed(o.value);
        this.cdr.markForCheck();
      }
      this.valueChange.emit(o.value);
    });
  }

  runEmptyAction() {
    this.dismissThen(() => this.action.emit());
  }

  private dismissThen(commit: () => void) {
    if (this.ownsEntry()) {
      // A host may navigate on change. Let Back and Angular's queued popstate
      // navigation finish first. Some webviews never dispatch the event.
      const popped = () => {
        clearTimeout(fallback);
        setTimeout(commit);
      };
      const fallback = setTimeout(() => {
        window.removeEventListener('popstate', popped);
        commit();
      }, 500);
      window.addEventListener('popstate', popped, { once: true });
      this.dismiss();
    } else {
      this.dismiss();
      commit();
    }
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
    // the shared .asm-menu layer ($z-drawer in styles/_layers.scss) still applies, read from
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
    if ((dialog || this.sheet) && menu.showPopover) {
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

  private ownsEntry() {
    return this.sheet && this.entry.held;
  }

  private releaseMenu() {
    this.leave?.();
    this.leave = undefined;
    this.observer?.disconnect();
    this.boxObserver?.disconnect();
    this.openingScrolls = undefined;
    window.visualViewport?.removeEventListener('resize', this.viewportChanged);
    window.visualViewport?.removeEventListener('scroll', this.viewportChanged);
    document.removeEventListener('scroll', this.closeOnScroll, true);
    document.removeEventListener('click', this.onDocClick, true);
    // mutation-gate equivalent `true`: only an open menu is released, and the open one is openInstance
    if (SelectMenuComponent.openInstance === this) SelectMenuComponent.openInstance = null;
    if (this.sheet) this.entry.release();
  }

  private close(): void {
    this.releaseMenu();
    this.restoreMenu();
    this.typed = '';
    this.open = false;
    this.touched();
    this.dismissed.emit();
  }

  private closeAndRefresh(): void {
    this.close();
    this.cdr.markForCheck();
  }

  private closeOnScroll = (e: Event) => {
    if (this.sheet || this.paused) return;
    // Scrolling the option list itself must not dismiss the menu.
    if (e.target instanceof Node && this.ownsNode(e.target)) return;
    // The browser can deliver the scroll that revealed this button *after* it opens.
    // A fixed menu is still anchored if the trigger hasn't moved since measurement. The page's
    // own scroll event targets the Document, not an Element, and arrives late the same way.
    const target = e.target;
    const around = target instanceof Element && target.contains(this.host.nativeElement);
    if (target instanceof Document || around) {
      // A late event of a scroll made before the press, while the panel still moves the button.
      const scroller = target instanceof Document ? target.documentElement : (target as Element);
      if (this.openingScrolls?.get(scroller) === `${scroller.scrollLeft} ${scroller.scrollTop}`)
        return;
      const now = this.host.nativeElement.querySelector('.asm-btn')?.getBoundingClientRect();
      if (now?.top === this.openedAt.top && now.left === this.openedAt.left) return;
      // A host's own lookup can shrink its box, and scroll it, under the person typing:
      // the list goes with its button, for as long as the box still shows it.
      const typing = this.movedMenu?.querySelector('input') === document.activeElement;
      if (this.customFind && typing && around && now) return this.follow(now, target as Element);
    }
    if (this.open) this.closeAndRefresh();
  };

  /**
   * A panel round the button can grow, shrink or be moved with no scroll. Looked at a frame
   * later, once the panel has placed itself for its new size.
   */
  private followBoxChanges(): void {
    const host = this.host.nativeElement;
    const box = host.closest('[popover],[aria-modal]');
    if (!box) return;
    this.boxObserver = new ResizeObserver(() =>
      requestAnimationFrame(() => {
        const now = host.querySelector('.asm-btn')?.getBoundingClientRect();
        if (!this.open || !now) return;
        if (now.top !== this.openedAt.top || now.left !== this.openedAt.left) this.follow(now, box);
      }),
    );
    for (let el = host.parentElement; el && box.contains(el); el = el.parentElement)
      this.boxObserver.observe(el);
  }

  private follow(button: DOMRect, box: Element): void {
    const middle = button.top + button.height / 2;
    const view = box.getBoundingClientRect();
    if (middle < view.top || middle > view.bottom) return this.dismiss();
    this.openedAt = button;
    this.place(this.movedMenu!);
  }

  ngOnDestroy(): void {
    this.labelObserver?.disconnect();
    if (this.open) this.releaseMenu();
    this.movedMenu?.remove();
    this.movedMenu = null;
  }

  /** True for the button and for the menu, wherever the menu is currently parented. */
  private ownsNode(n: Node | null): boolean {
    if (!n) return false;
    return this.host.nativeElement.contains(n) || !!this.movedMenu?.contains(n);
  }

  private onDocClick = (e: MouseEvent) => {
    if (this.sheet || this.paused || this.ownsNode(e.target as Node)) return;
    // Spend a click on the containing dialog's backdrop on this layer alone.
    const dialog = this.host.nativeElement.closest('[aria-modal="true"]');
    if (!dialog || dialog.contains(e.target as Node)) return this.closeAndRefresh();
    e.preventDefault();
    e.stopPropagation();
    this.dismiss();
  };

  /**
   * True while any select menu is open. A dialog that closes on Escape asks this first: the
   * menu is the innermost layer, so Escape closes the menu and leaves the dialog open.
   */
  static isAnyOpen(): boolean {
    return SelectMenuComponent.openInstance !== null;
  }

  /** The open menu, for a sheet around it that has to close it before itself. */
  static opened(): SelectMenuComponent | null {
    return SelectMenuComponent.openInstance;
  }

  /** Marks the Escape handled, so a dialog that hears it after the menu closed leaves it be. */
  @HostListener('document:keydown.escape', ['$event'])
  onEscape(e: Event): void {
    if (!this.open || this.paused) return;
    e.preventDefault();
    this.dismiss();
  }

  @HostListener('window:resize')
  onResize(): void {
    if (!this.open || this.paused) return;
    if (this.sheet && window.matchMedia(PHONE_QUERY).matches) return;
    const sameWidth = window.innerWidth === this.openingWidth;
    const finding = this.movedMenu?.querySelector('input') === document.activeElement;
    if (!this.sheet && this.touch() && sameWidth && finding) {
      // A popover host moves itself for the new height, so measure after this frame.
      setTimeout(() => {
        if (!this.movedMenu) return;
        this.openedAt = this.host.nativeElement.querySelector('.asm-btn')!.getBoundingClientRect();
        this.place(this.movedMenu);
      });
      return;
    }
    this.dismiss();
  }

  /**
   * Keyboard support the native <select> had: the arrows, Home and End move the highlight,
   * typing jumps to the next option starting with the letters typed, Enter picks.
   */
  @HostListener('keydown', ['$event'])
  onKeydown(e: KeyboardEvent): void {
    if (e.isComposing || this.disabled) return;
    if (this.open && e.key === 'Escape') {
      e.stopPropagation();
      this.onEscape(e);
      return;
    }
    if (this.busy) {
      e.stopPropagation();
      return;
    }
    if (!this.open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.openMenu();
      }
      return;
    }
    this.onOpenKey(e);
  }

  private onOpenKey(e: KeyboardEvent) {
    if (e.key === 'Tab') {
      this.keys = false;
      if (!this.sheet && !this.customFind) {
        const action = this.movedMenu?.querySelector<HTMLButtonElement>('.app-menu-empty button');
        if (action && !e.shiftKey && e.target !== action) {
          e.preventDefault();
          action.focus({ preventScroll: true });
        } else this.dismiss();
      }
      return;
    }
    if (
      e.target instanceof HTMLInputElement &&
      !['ArrowDown', 'ArrowUp', 'Enter', 'Home', 'End'].includes(e.key)
    )
      return;
    if (
      e.target instanceof HTMLButtonElement &&
      e.key === 'Enter' &&
      !this.keys &&
      this.movedMenu?.contains(e.target)
    )
      return;
    if (!this.rows.length && this.customFind && e.key !== 'Enter') return;
    this.navigate(e);
  }

  private navigate(e: KeyboardEvent) {
    e.stopPropagation();
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) this.keys = true;
    const last = this.rows.length - 1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (this.sheet) this.movedMenu?.querySelector('input')?.focus({ preventScroll: true });
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const next = this.activeIdx + step;
      this.highlight(
        // mutation-gate equivalent `last > 0`: with one row, wrapping and clamping both give row 0
        this.customFind && last >= 0
          ? next < 0
            ? last
            : next % (last + 1)
          : Math.min(last, Math.max(0, next)),
      );
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      this.highlight(e.key === 'Home' ? 0 : last);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      this.chooseHighlighted();
    } else if (/^\S$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      this.keys = true;
      this.typeAhead(e);
    }
  }

  private chooseHighlighted(): void {
    // A custom picker can offer Create as its only row. That needs an explicit choice.
    const row =
      this.rows[this.activeIdx] ??
      (!this.customFind && this.rows.length === 1 ? this.rows[0] : undefined);
    if (row) this.choose(row);
  }

  private highlight(i: number): void {
    this.activeIdx = i;
    // While open the menu is parked on <body> (or its popover), not under the host.
    const menu = this.movedMenu?.querySelector<HTMLElement>('.choices');
    // mutation-gate equivalent `menu.querySelectorAll`: highlight runs only while open, when the menu is parked
    const item = menu?.querySelectorAll<HTMLElement>('.app-menu-item')[i];
    if (!menu || !item) return;
    // Scroll the option list alone. scrollIntoView also scrolls every scrolling ancestor, and a
    // menu parked in a popover (the View panel) scrolled that panel too while its opening
    // transform made it the menu's containing block. The trigger moved and the menu closed
    // under the next key (MtgEngine#470). Layout offsets, not client rects: the menu's own
    // opening motion scales it, and a scaled rect is not a scrollTop.
    if (this.sheet && this.keys && menu.tabIndex === 0) menu.focus({ preventScroll: true });
    // Keep the row clear of the fade (the list's scroll padding). A list too short for that
    // shares what room it has. The browser stops at both ends, where there is no fade.
    const fade = parseFloat(getComputedStyle(menu).scrollPaddingTop) || 0;
    const room = Math.max(0, Math.min(fade, (menu.clientHeight - item.offsetHeight) / 2));
    const top = item.offsetTop - room;
    const bottom = item.offsetTop + item.offsetHeight + room - menu.clientHeight;
    if (top < menu.scrollTop) menu.scrollTop = top;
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
    const n = this.rows.length;
    // A new prefix may still match the highlighted option; a repeated letter moves past it.
    const from = prefix.length > 1 ? this.activeIdx : this.activeIdx + 1;
    for (let k = 0; k < n; k++) {
      const i = (((from + k) % n) + n) % n;
      if (this.rows[i].label.toLowerCase().startsWith(prefix)) {
        this.highlight(i);
        return;
      }
    }
  }
}
