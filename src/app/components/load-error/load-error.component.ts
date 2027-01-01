import { SignInReturn } from '../../services/sign-in-return.service';
import { FailureKind } from '../../utils/http-error.utils';
import { focusHeading } from '../../shared/route-focus.service';
import {
  AfterViewInit,
  booleanAttribute,
  ElementRef,
  inject,
  OnChanges,
  OnDestroy,
  signal,
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { takeLoadMoreFocus } from './load-more.directive';
import { RetryHold } from './retry-hold';

/**
 * A page's "this did not load" state — distinct from its empty state, which says there is
 * nothing here. It has the empty state's type but a shorter footprint, so the button stays on
 * a small screen, and offers one action: usually a retry. A message that asks the reader to
 * wait ("Try again in 37 seconds.") holds that retry until the wait is over (MtgEngine#982).
 *
 * Headings name what failed, with no full stop: "Search didn't work" for any search,
 * "<Things> didn't load" for a read ("Cards didn't load", "This post didn't load"), and
 * "<Thing> not found" when there is nothing to retry. A 401 replaces both the heading and the retry with sign-in.
 *
 * While `busy` the button stays focusable (aria-disabled, not disabled) so a keyboard or
 * screen-reader user who pressed it is not dropped to <body> mid-retry.
 */
@Component({
  selector: 'app-load-error',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './load-error.component.html',
  styleUrls: ['./load-error.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoadErrorComponent implements OnChanges, AfterViewInit, OnDestroy {
  @Input() focusTarget?: Element | null;
  /** Within focusTarget, prefer the first match that appeared with the retry. */
  @Input() focusNew = '';
  private previous = new Set<Element>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private retryRoot?: HTMLElement;
  readonly announcement = signal('');
  private frame = 0;
  private clearAlert?: ReturnType<typeof setTimeout>;

  private readonly login = inject(SignInReturn);
  signIn = false;
  title = '';

  private readonly hold = new RetryHold();
  readonly held = this.hold.held;
  /** Said once, politely, when a wait ends. */
  readonly ready = signal('');
  private heldFor = '';

  /** A ProblemDetails sentence can repeat both the heading and the action verbatim. */
  get detail(): string {
    return this.signIn || this.words === this.heading + '. ' + this.actionLabel + '.'
      ? ''
      : this.words;
  }

  get shown(): string {
    return this.heldFor === this.words ? this.hold.text() : this.words;
  }

  ngOnChanges(): void {
    this.signIn = !this.reasonOnly && this.failure?.kind === 'sign-in';
    this.title = this.reasonOnly || this.signIn ? this.words : this.heading;
    // A new wait starts with a new failure, not while its retry is in flight.
    if (!this.busy) {
      this.heldFor = !this.reasonOnly && this.actionLabel === 'Try again' ? this.words : '';
      this.ready.set('');
      this.hold.start(this.heldFor, () => this.ready.set('You can try again now.'));
    }
    cancelAnimationFrame(this.frame);
    clearTimeout(this.clearAlert);
    this.announcement.set('');
    if (this.busy) return;
    if (this.reasonOnly) {
      this.restoreFocus();
      // At large text the answer can be below the field's viewport. Keep focus
      // in the field and scroll only far enough to read the whole sentence. A later
      // page's reader is not typing, and may have scrolled away.
      queueMicrotask(() => {
        const { activeElement } = this.host.nativeElement.ownerDocument;
        if (activeElement instanceof HTMLInputElement) this.showReason();
      });
    }
    this.retryRoot = undefined;
    // Give the empty live region a turn in the accessibility tree, also on repeated failures.
    this.frame = requestAnimationFrame(() => {
      this.frame = requestAnimationFrame(() => {
        // A search brings its answer into view. Two frames on, because a page that puts
        // back its scroll place when a search ends (Explore) does it by then.
        if (this.signIn && this.failure?.search)
          this.host.nativeElement.scrollIntoView({ block: 'nearest' });
        this.announcement.set(
          this.reasonOnly ? this.words : [this.title, this.detail].join(' ').trim(),
        );
        // Keep only the visible copy in the reading order once the alert has fired.
        this.clearAlert = setTimeout(() => this.announcement.set(''), 1000);
      });
    });
  }

  /** A failure that took the place of the reader's "Load more" takes its focus too. */
  ngAfterViewInit(): void {
    // The button goes, or goes off, later in the same pass.
    queueMicrotask(() => {
      const host = this.host.nativeElement;
      if (this.takeFocus && this.signIn) return this.focusSignIn();
      const place = takeLoadMoreFocus(host);
      if (!place) return;
      if (this.reasonOnly) {
        // Focus reads the sentence, so the alert would say it a second time.
        cancelAnimationFrame(this.frame);
        focusHeading(host, { preventScroll: true });
        if (place === 'show') this.showReason();
        return;
      }
      const retry = host.querySelector('button')!;
      retry.focus({ preventScroll: true });
      // The reader scrolled away while it loaded: the page stays where they are.
      if (place === 'keep') return;
      // The failure is taller than the button was: move only as far as it takes to show all of
      // it, and the button even where the whole does not fit.
      host.scrollIntoView({ block: 'nearest' });
      retry.scrollIntoView({ block: 'nearest' });
    });
  }

  ngOnDestroy(): void {
    this.hold.stop();
    cancelAnimationFrame(this.frame);
    clearTimeout(this.clearAlert);
    this.restoreFocus();
  }

  /** Not from a control the reader has since moved to outside the panel's own dialog. */
  private focusSignIn(): void {
    const host = this.host.nativeElement;
    const { activeElement, body } = host.ownerDocument;
    const dialog = host.closest('[role="dialog"]');
    if (activeElement && activeElement !== body && !dialog?.contains(activeElement)) return;
    host.querySelector<HTMLElement>('.le-action')!.focus({ preventScroll: true });
    host.scrollIntoView({ block: 'nearest' });
  }

  /** The words alone: the panel's own padding would push the field above them off a phone. */
  private showReason(): void {
    this.host.nativeElement.querySelector('.le-text')!.scrollIntoView({ block: 'nearest' });
  }

  private restoreFocus(): void {
    const root = this.retryRoot;
    if (!root) return;
    // Let the replacement render. Angular normally removes the button first, but a
    // list's leave animation can keep it focused. Respect navigation and any new focus.
    queueMicrotask(() => {
      const { activeElement, body } = root.ownerDocument;
      if (
        !root.isConnected ||
        (activeElement !== body && !this.host.nativeElement.contains(activeElement))
      )
        return;
      const target = this.retryTarget(root);
      if (target instanceof HTMLElement) focusHeading(target, { preventScroll: true });
    });
  }

  private retryTarget(root: HTMLElement): Element | null {
    if (!this.focusTarget) return root.querySelector('h1');
    if (!this.focusNew) return this.focusTarget;
    // Sorting and filtering can put new cards before or between the old ones.
    return (
      Array.from(this.focusTarget.querySelectorAll(this.focusNew)).find(
        (item) => !this.previous.has(item),
      ) ?? this.focusTarget
    );
  }

  /** What failed, in the page's own words. A 'sign-in' failure shows its own instead. */
  @Input() heading = '';
  /** How to recover. Without one, the failure's own words. */
  @Input() message = '';
  /** What failed, as its kind: a 'sign-in' one offers Sign in in place of the action. */
  @Input() failure?: { message?: string; kind?: FailureKind; search?: boolean } | null;
  /** An action's Sign in button replaced the control that was pressed: it takes the focus. */
  @Input({ transform: booleanAttribute }) takeFocus = false;

  /** The words on the panel. */
  get words(): string {
    return this.message || this.failure?.message || '';
  }
  /** A refused search needs an edit. The reason stands alone. */
  @Input() reasonOnly = false;
  @Input() actionLabel = 'Try again';
  /** The action is in flight. */
  @Input() busy = false;
  @Output() action = new EventEmitter<void>();
  /** A dialog's way out, drawn before Sign in, which is then its main button. Emits `second`. */
  @Input() cancelLabel = '';
  /** A second way out, drawn beside the action when it has a label. */
  @Input() secondLabel = '';
  @Output() second = new EventEmitter<void>();

  press(): void {
    if (this.busy || this.held()) return;
    if (this.signIn) {
      this.login.signIn();
      return;
    }
    const host = this.host.nativeElement;
    if (this.actionLabel === 'Try again' && host.contains(host.ownerDocument.activeElement)) {
      if (this.focusNew && this.focusTarget) {
        this.previous = new Set(Array.from(this.focusTarget.querySelectorAll(this.focusNew)));
      }
      this.retryRoot = host.closest('main') ?? host.parentElement ?? undefined;
    }
    this.action.emit();
  }
}
