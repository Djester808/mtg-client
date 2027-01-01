import {
  AfterViewChecked,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  HostListener,
  inject,
  OnInit,
  signal,
  ViewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { navBarBottom } from '../../shared/shell-metrics';
import {
  asksRoom,
  covered,
  isField,
  toastObstacles,
  underHead,
  undoBanner,
} from './toast-placement';
import { raiseLayer, raiseLine, sheetOpen, watchLayers } from './toast-layer';
import { CommonModule, DOCUMENT } from '@angular/common';
import { motionReduced } from '../../shared/reorder-motion.directive';
import { animate, style, transition, trigger } from '@angular/animations';
import { ToastService, Toast } from '../../services/toast.service';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { needsReason, NEEDS_CONNECTION_ID } from '../../shared/needs-connection.directive';

@Component({
  selector: 'app-toast-container',
  standalone: true,
  imports: [CommonModule],
  template: `
    <!-- Kept mounted so screen readers announce changes. Its height offsets the shell. -->
    <div
      #statusLine
      class="status-line"
      [class.is-up]="toastService.status() !== null"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <ng-container *ngIf="statusParts() as words">
        <i class="status-icon bi bi-exclamation-triangle-fill" aria-hidden="true"></i>
        <span class="status-msg">
          <span class="status-words"
            >{{ words.before
            }}<span *ngIf="words.stamp" class="status-stamp">{{ words.stamp }}</span
            >{{ words.after }}</span
          >&ngsp;<button
            *ngIf="notice.canRetry() || retryFocused()"
            type="button"
            class="status-retry"
            aria-label="Try again"
            [attr.aria-busy]="notice.checking()"
            [attr.aria-disabled]="notice.canRetry() ? null : 'true'"
            [class.is-loading]="notice.checking()"
            (focus)="rememberRetry($event)"
            (blur)="retryFocused.set(false)"
            (click)="notice.canRetry() && notice.retry.next()"
          >
            <span aria-hidden="true">Try again</span>
          </button>
        </span>
      </ng-container>
    </div>
    <!-- What every control that needs the server points its aria-describedby at while it is
         off (NeedsConnectionDirective). Hidden: a description is read from a hidden node. -->
    <span [id]="needsConnectionId" hidden>{{ reason() }}</span>
    <!-- The stack is the live region, present before any toast: a region inserted together
         with its text, as each toast used to be, is not announced. role="status" is atomic by
         default, which would re-read every toast still up (a persistent offline notice, say)
         each time another arrives, so only the toast just added is read.
         Errors stay polite like the rest: the global error toast fires at any moment and asks
         for nothing at once, and a second, assertive region would split the stack's order. -->
    <!-- A toast waiting its turn on a phone is in the stack but out of sight, so it is read
         when it arrives, like every other, and not read a second time when it shows. -->
    <!-- Reduced motion puts each toast in a state with no transition: Angular animations run on
         the Web Animations API, which the global CSS reduce-motion rule does not reach. Escape closes
         the newest persistent toast while focus is inside the stack. -->
    <!-- Moved into an open modal dialog, and shown as a popover over an open popover sheet
         (toast-layer.ts). Its taps, presses and focus stay in it: see listen(). -->
    <div #layer class="toast-layer" [class.at-top]="atTop">
      <div
        class="toast-stack"
        role="status"
        aria-atomic="false"
        aria-relevant="additions"
        (keydown.escape)="escape()"
      >
        <div
          *ngFor="
            let t of toastService.toasts$ | async;
            trackBy: trackById;
            let i = index;
            let n = count
          "
          class="toast"
          [attr.data-id]="t.id"
          [ngClass]="t.kind"
          [class.is-persistent]="t.durationMs <= 0"
          [class.is-queued]="toastService.isQueued(i, n)"
          [@toastAnim]="reducedMotion ? 'still' : 'slide'"
        >
          <span class="toast-icon" aria-hidden="true">{{ t.icon }}</span>
          <span class="toast-msg">{{ t.message }}</span>
          <!-- A toast that stays until closed needs a way to close it that a keyboard reaches.
               A waiting toast has none: it is out of sight, so it must be out of the tab order. -->
          <button
            *ngIf="t.durationMs <= 0 && !toastService.isQueued(i, n)"
            type="button"
            class="toast-close"
            aria-label="Dismiss notification"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>
      </div>
    </div>
  `,
  styleUrls: ['./toast-container.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  animations: [
    trigger('toastAnim', [
      // The 'still' state has no transitions: a toast appears and leaves at once.
      transition('void => slide', [
        style({ opacity: 0, transform: 'translateX(32px)' }),
        animate(
          '180ms cubic-bezier(0.34,1.2,0.64,1)',
          style({ opacity: 1, transform: 'translateX(0)' }),
        ),
      ]),
      transition('slide => void', [
        // A dismissed toast fades over whatever it covered; the tap goes to that, not to it.
        style({ pointerEvents: 'none' }),
        animate('150ms ease', style({ opacity: 0, transform: 'translateX(32px)' })),
      ]),
    ]),
  ],
})
export class ToastContainerComponent implements OnInit, AfterViewChecked {
  /**
   * Below `$bp-phone` the stack moves to the top, under the navbar: at the bottom it sat on a
   * failed-load panel's retry, and the collection undo banner owns the bottom edge. The same
   * signal puts the phone queue in one-at-a-time, so the two never disagree.
   */
  private readonly isPhone = inject(BreakpointsService).isPhone;
  get atTop(): boolean {
    return this.isPhone();
  }

  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Where focus was before it entered the stack, so closing a toast hands it back. */
  private returnFocusTo: HTMLElement | null = null;
  /** The field last typed in, which a toast keeps clear of after its button took focus. */
  private lastField: HTMLElement | null = null;
  private newest = 0;
  private placed = 0;

  @ViewChild('statusLine', { static: true })
  private readonly statusLine!: ElementRef<HTMLElement>;
  @ViewChild('layer', { static: true })
  private readonly layerRef!: ElementRef<HTMLElement>;
  private get layer(): HTMLElement {
    return this.layerRef.nativeElement;
  }
  /** The Undo banner the toast sits above, and whether a finger is on a toast. */
  private parkedOn: Element | null = null;
  private pressed = false;
  private pointerDown = false;

  private readonly destroyRef = inject(DestroyRef);

  readonly reason = computed(() => needsReason(this.notice));
  readonly needsConnectionId = NEEDS_CONNECTION_ID;

  // Keep the saved timestamp together if it fits. On a very narrow screen let
  // the date and clock wrap as two units, never through the middle of a number.
  readonly statusParts = computed(() => {
    const text = this.toastService.status();
    if (!text) return null;
    const [before, stamp, after] = text.split(/([^ ]+\u00a0[^ ]+)/);
    return { before, stamp: stamp?.replace(/\u00a0(?=\d+:)/, ' '), after };
  });
  readonly notice = inject(OfflineNoticeService);
  private beforeRetry: HTMLElement | null = null;
  /** A focused Try again stays, off, when the network drops under it: focus has a place. */
  readonly retryFocused = signal(false);

  rememberRetry(event: FocusEvent): void {
    this.retryFocused.set(true);
    this.beforeRetry = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null;
  }

  constructor(public toastService: ToastService) {}

  ngOnInit(): void {
    this.notice.restored.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (!this.statusLine.nativeElement.contains(this.document.activeElement)) return;
      const target = this.beforeRetry?.isConnected
        ? this.beforeRetry
        : this.document.getElementById('main');
      target?.focus({ preventScroll: true });
    });
    this.toastService.toasts$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((toasts) => {
      this.newest = toasts.at(-1)?.id ?? 0;
      // Before the text is drawn, so the live region is in its place when it changes.
      raiseLayer(this.layer, this.host.nativeElement, toasts.length > 0);
    });
    this.destroyRef.onDestroy(
      watchLayers(this.layer, () => {
        const up = !!this.layer.querySelector('.toast');
        raiseLayer(this.layer, this.host.nativeElement, up);
        raiseLine(this.statusLine.nativeElement, this.host.nativeElement);
        this.keepClear();
      }),
    );
    this.destroyRef.onDestroy(this.listen());
    this.destroyRef.onDestroy(this.watchBanner());
    // The status line's height is how far the page starts below the bar. Measured rather
    // than fixed: the text wraps on a narrow phone and grows with the text-size setting.
    const root = this.document.documentElement;
    const observer = new ResizeObserver(([entry]) => {
      const height = entry.borderBoxSize[0].blockSize;
      // Reclaim the line's space only after the finger leaves its target.
      if (height || !this.pointerDown) root.style.setProperty('--status-h', `${height}px`);
    });
    observer.observe(this.statusLine.nativeElement);
    this.destroyRef.onDestroy(() => {
      // mutation-gate equivalent `;`: a removed element is not reported, so this only frees memory
      observer.disconnect();
      root.style.removeProperty('--status-h');
      // It may sit in a dialog by now, out of the view Angular removes.
      this.statusLine.nativeElement.remove();
    });
  }

  /** A new toast is placed once it is drawn and before it is painted, so it never jumps. */
  ngAfterViewChecked(): void {
    if (this.newest <= this.placed) return;
    this.placed = this.newest;
    this.place(false);
  }

  @HostListener('document:focusin', ['$event.target'])
  trackField(target: EventTarget | null): void {
    if (isField(target)) this.lastField = target;
    this.keepClear();
  }

  /** A turned phone lays itself out after the event, so it is looked at a frame later. */
  @HostListener('window:resize')
  onResize(): void {
    this.document.defaultView!.requestAnimationFrame(() => this.keepClear());
  }

  keepClear(): void {
    this.place(this.layer.classList.contains('is-flipped'));
  }

  /**
   * A tap on a toast is the toast's alone: every panel that closes on an outside press or focus
   * would otherwise close under it. Heard on the window in capture, so before all of them.
   */
  private listen(): () => void {
    const view = this.document.defaultView!;
    const own = (event: Event) => {
      if (event.type === 'pointerdown') this.pointerDown = !!this.toastService.status();
      const target = event.target as Element;
      // As with a toast, a pointer retry must not blur a field or dismiss an open window.
      if (this.statusLine.nativeElement.contains(target) && target.closest('button')) {
        if (event.type === 'mousedown') event.preventDefault();
        if (event.type === 'pointerdown' || event.type === 'mousedown') event.stopPropagation();
        return;
      }
      if (!this.layer.contains(target)) return;
      event.stopPropagation();
      if (event.type === 'pointerdown') this.pressed = true;
      // The field being typed in keeps focus, and a phone its keyboard.
      else if (event.type === 'mousedown') event.preventDefault();
      else if (event.type === 'focusin') this.rememberFocus(event as FocusEvent);
      else {
        const toast = target.closest<HTMLElement>('.toast');
        if (toast) this.dismiss(Number(toast.dataset['id']));
      }
    };
    const release = () => {
      if (this.pointerDown && !this.toastService.status())
        this.document.documentElement.style.removeProperty('--status-h');
      this.pointerDown = false;
      this.pressed = false;
      // After the click, which may take the toast away.
      setTimeout(() => this.leaveBanner());
    };
    const types = ['pointerdown', 'mousedown', 'click', 'focusin'];
    types.forEach((type) => view.addEventListener(type, own, true));
    view.addEventListener('pointerup', release, true);
    view.addEventListener('pointercancel', release, true);
    return () => {
      types.forEach((type) => view.removeEventListener(type, own, true));
      view.removeEventListener('pointerup', release, true);
      view.removeEventListener('pointercancel', release, true);
    };
  }

  private watchBanner(): () => void {
    const observer = new MutationObserver(() => this.leaveBanner());
    observer.observe(this.document.body, { subtree: true, childList: true });
    return () => observer.disconnect();
  }

  /** The banner the toast sat above has gone: back to its own place, in a glide. */
  private leaveBanner(): void {
    if (!this.parkedOn || this.parkedOn.isConnected || this.pressed) return;
    this.parkedOn = null;
    const from = this.layer.getBoundingClientRect().top;
    this.place(false);
    const by = from - this.layer.getBoundingClientRect().top;
    if (by && !this.reducedMotion) {
      this.layer.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], {
        duration: 180,
        easing: 'ease-out',
      });
    }
  }

  /**
   * Puts the stack at its usual edge (`flipped` false) or the other one (MtgEngine#1066). It
   * stays at `first` unless that covers something the reader needs and the other edge covers
   * less of it. On phones, keep both the title and Undo free when both edges
   * are occupied. On desktop, move above Undo only if the chosen edge covers it.
   */
  private place(first: boolean): void {
    const layer = this.layer;
    const drawn = Array.from(layer.querySelectorAll('.toast:not(.is-queued)'));
    if (!drawn.length) return;
    layer.style.top = layer.style.bottom = '';
    // Before anything is measured: it changes the toasts' height.
    layer.classList.toggle('gives-room', asksRoom(this.document));
    const obstacles = toastObstacles(this.document, this.lastField);
    const coveredAt = (flipped: boolean) => {
      layer.classList.toggle('is-flipped', flipped);
      return drawn.reduce((total, t) => total + covered(t.getBoundingClientRect(), obstacles), 0);
    };
    let there = coveredAt(first);
    if (there) {
      const other = coveredAt(!first);
      if (other < there) there = other;
      else layer.classList.toggle('is-flipped', first);
    }
    // Both edges cover something a dialog holds: its head, a field or an action row. Look
    // for a better place between them then.
    const from = underHead(this.document);
    if (there && from !== undefined) this.moveToFreest(from, there, drawn, obstacles);
    const banner = undoBanner(this.document);
    this.parkedOn = null;
    if (!banner) return;
    const onBanner = drawn.some((t) => covered(t.getBoundingClientRect(), [[banner, 1]]));
    if (!onBanner && !(this.atTop && there)) return;
    const { top, bottom } = layer.style;
    layer.style.top = 'auto';
    layer.style.bottom = `${this.document.defaultView!.innerHeight - banner.top + 8}px`;
    // No room above it, as over Select mode's dock at large text: directly under it then.
    if (layer.getBoundingClientRect().top < navBarBottom(this.document)) {
      layer.style.top = `${banner.bottom + 8}px`;
      layer.style.bottom = 'auto';
    }
    // Leaving a free banner is only worth it for a better place: the one above it may be a
    // field, or behind the keyboard.
    const moved = drawn.reduce((sum, t) => sum + covered(t.getBoundingClientRect(), obstacles), 0);
    if (!onBanner && moved >= there) Object.assign(layer.style, { top, bottom });
    else this.parkedOn = this.document.querySelector('.collection-undo-banner');
  }

  /**
   * Tries the stack at `from`, then every few pixels from under the bar to the foot of the
   * screen, and leaves it at the first place that covers the least, or at its edge when no
   * place covers less than `there`, what it covers now.
   */
  private moveToFreest(
    from: number,
    there: number,
    drawn: Element[],
    obstacles: [DOMRect, number][],
  ): void {
    const style = this.layer.style;
    // The foot itself: the flipped edge stands above a selection dock, which is out of reach
    // behind a dialog.
    style.top = 'auto';
    style.bottom = 'calc(8px + var(--safe-bottom))';
    const lowest = this.layer.getBoundingClientRect().top;
    // Every toast moves by the same distance. Score the whole stack without laying it
    // out again at every candidate.
    // `top` is taken as measured from the screen: a `transform` or `filter` on an ancestor of a
    // layer that is not a popover would break that.
    const boxes = drawn.map((toast) => toast.getBoundingClientRect());
    const spots = [from];
    for (let top = navBarBottom(this.document) + 2; top < lowest; top += 2) spots.push(top);
    spots.push(lowest);
    let best: number | undefined;
    let least = there;
    for (const spot of spots) {
      const top = Math.min(spot, lowest);
      const cost = boxes.reduce((sum, box) => sum + covered(box, obstacles, top - lowest), 0);
      if (cost < least) [best, least] = [top, cost];
      if (!least) break;
    }
    if (best === undefined) style.top = style.bottom = '';
    else {
      style.top = `${best}px`;
      style.bottom = 'auto';
    }
  }

  /** Read on every change detection, so switching the setting takes effect on the next toast. */
  get reducedMotion(): boolean {
    return motionReduced(this.document);
  }

  rememberFocus(event: FocusEvent): void {
    const from = event.relatedTarget;
    if (from instanceof HTMLElement && !this.layer.contains(from)) {
      this.returnFocusTo = from;
    }
  }

  /** Escape closes an open sheet first; the directive on a window hands it on (dialog-focus). */
  escape(): void {
    if (!sheetOpen(this.document, this.layer)) this.dismissNewestPersistent();
  }

  dismiss(id: number): void {
    const hadFocus = this.layer.contains(this.document.activeElement);
    this.toastService.dismiss(id);
    if (hadFocus && this.returnFocusTo?.isConnected) this.returnFocusTo.focus();
  }

  dismissNewestPersistent(): void {
    const toasts = this.toastService.toasts$;
    let list: Toast[] = [];
    toasts.subscribe((t) => (list = t)).unsubscribe();
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].durationMs <= 0 && !this.toastService.isQueued(i, list.length)) {
        this.dismiss(list[i].id);
        return;
      }
    }
  }

  trackById(_: number, t: Toast): number {
    return t.id;
  }
}
