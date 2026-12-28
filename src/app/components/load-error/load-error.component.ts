import { focusHeading } from '../../shared/route-focus.service';
import {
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

/**
 * A page's "this did not load" state — distinct from its empty state, which says there is
 * nothing here. It takes the empty state's place and footprint, so nothing jumps when one
 * replaces the other, and offers one action: usually a retry.
 *
 * Headings name what failed, with no full stop: "Search didn’t work" for any search,
 * "<Things> didn't load" for a read ("Cards didn't load", "This post didn't load"), and
 * "<Thing> not found" when there is nothing to retry. The action is "Try again".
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
export class LoadErrorComponent implements OnChanges, OnDestroy {
  @Input() focusTarget?: Element | null;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private retryRoot?: HTMLElement;
  readonly announcement = signal('');
  private frame = 0;

  ngOnChanges(): void {
    cancelAnimationFrame(this.frame);
    this.announcement.set('');
    if (this.busy) return;
    this.retryRoot = undefined;
    // Give the empty live region a turn in the accessibility tree, also on repeated failures.
    this.frame = requestAnimationFrame(() => {
      this.frame = requestAnimationFrame(() =>
        this.announcement.set([this.heading, this.message].join(' ').trim()),
      );
    });
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.frame);
    const root = this.retryRoot;
    if (!root) return;
    // Angular removes the button before destroying its view. Let the replacement render
    // and respect both navigation away and a person who already focused another control.
    queueMicrotask(() => {
      if (!root.isConnected || root.ownerDocument.activeElement !== root.ownerDocument.body) return;
      const target = this.focusTarget ?? root.querySelector('h1');
      if (target instanceof HTMLElement) focusHeading(target, { preventScroll: true });
    });
  }

  /** What failed, in the page's own words. */
  @Input({ required: true }) heading = '';
  /** How to recover. */
  @Input() message = '';
  @Input() actionLabel = 'Try again';
  /** The action is in flight. */
  @Input() busy = false;
  @Output() action = new EventEmitter<void>();

  press(): void {
    if (this.busy) return;
    const host = this.host.nativeElement;
    if (this.actionLabel === 'Try again' && host.contains(host.ownerDocument.activeElement)) {
      this.retryRoot = host.closest('main') ?? host.parentElement ?? undefined;
    }
    this.action.emit();
  }
}
